//! ビューワーウィンドウが、いまどのファイルを表示しているかの控え。
//! ビューワーは同じウィンドウのまま前後のファイルへ移れるので、ウィンドウのラベル（開いたときの
//! パスから作る）では「このファイルはもう開いているか」を判定できない。Tauri に依存しない。

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use crate::window_label::viewer_label;

/// ファイルを開こうとしたときの判定。
#[derive(Debug, PartialEq)]
pub enum Claim {
    /// そのファイルを表示中のウィンドウがある（ラベル）。新しく作らず、これを前に出す
    Existing(String),
    /// 表示中のウィンドウは無い。このラベルで新しく作る
    New(String),
}

#[derive(Default)]
pub struct ViewerRegistry {
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    /// ウィンドウのラベル → 表示中のファイルのパス
    showing: HashMap<String, String>,
    /// claim で渡したが、ウィンドウができたのをまだ確かめていないラベル。
    /// ウィンドウを作るのはフロント側で、できるまでに別のファイルの claim が来ることがある
    pending: HashSet<String>,
}

impl ViewerRegistry {
    /// label のウィンドウが path を表示していることを覚える（開いたとき、前後のファイルへ移ったとき）。
    pub fn set_showing(&self, label: &str, path: &str) {
        if let Ok(mut state) = self.state.lock() {
            state.pending.remove(label);
            state.showing.insert(label.to_string(), path.to_string());
        }
    }

    /// path を開くときに、既存のウィンドウを使うか、新しく作るかを決める。
    /// is_open は、そのラベルのウィンドウがいま存在するかを返す。閉じたウィンドウの控えは捨てる。
    ///
    /// 新しく作る場合は、作る前からそのラベルで path を覚えておく。ウィンドウができるまでのあいだに
    /// 同じファイルをもう一度開くと、同じラベルを返す（同じラベルのウィンドウは 2 つ作れないので、
    /// 2 枚目はできない。作成に失敗していた場合は、これが作り直しになる）。
    pub fn claim(&self, path: &str, is_open: impl Fn(&str) -> bool) -> Claim {
        let Ok(mut state) = self.state.lock() else {
            return Claim::New(viewer_label(path));
        };
        let State { showing, pending } = &mut *state;
        // できたのを確かめられたウィンドウは、作成待ちから外す
        pending.retain(|label| !is_open(label));
        // 閉じたウィンドウの控えを捨てる。作成待ちは、まだ存在しなくても残す
        showing.retain(|label, _| is_open(label) || pending.contains(label));

        let mut labels: Vec<&String> = showing
            .iter()
            .filter(|(_, shown)| shown.as_str() == path)
            .map(|(label, _)| label)
            .collect();
        // いま存在するウィンドウを先に、その中ではラベルの順に（毎回同じものを選ぶ）
        labels.sort_by_key(|label| (pending.contains(*label), (*label).clone()));
        if let Some(label) = labels.first() {
            let label = (*label).clone();
            return if pending.contains(&label) {
                Claim::New(label)
            } else {
                Claim::Existing(label)
            };
        }

        // このファイルから開いたウィンドウが、別のファイルへ移って残っていることがある。
        // そのラベルは使えないので、空いている番号を付ける
        let base = viewer_label(path);
        let mut label = base.clone();
        let mut number = 2;
        while showing.contains_key(&label) || is_open(&label) {
            label = format!("{base}-{number}");
            number += 1;
        }
        showing.insert(label.clone(), path.to_string());
        pending.insert(label.clone());
        Claim::New(label)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const A1: &str = "/m/manga/a1.zip";
    const A2: &str = "/m/manga/a2.zip";

    /// 開いているウィンドウのラベルの一覧から、is_open を作る
    fn open(labels: &[&str]) -> impl Fn(&str) -> bool {
        let labels: Vec<String> = labels.iter().map(|l| l.to_string()).collect();
        move |label| labels.iter().any(|l| l == label)
    }

    #[test]
    fn a_file_nobody_shows_gets_a_new_window_labelled_from_its_path() {
        let registry = ViewerRegistry::default();
        assert_eq!(registry.claim(A1, open(&[])), Claim::New(viewer_label(A1)));
    }

    #[test]
    fn a_file_that_is_already_shown_reuses_its_window() {
        let registry = ViewerRegistry::default();
        let Claim::New(label) = registry.claim(A1, open(&[])) else {
            panic!("expected a new window");
        };
        registry.set_showing(&label, A1);

        assert_eq!(registry.claim(A1, open(&[&label])), Claim::Existing(label));
    }

    #[test]
    fn a_window_that_moved_to_another_file_answers_for_the_file_it_shows_now() {
        let registry = ViewerRegistry::default();
        let first = viewer_label(A1);
        registry.set_showing(&first, A1);
        // a1.zip のウィンドウで、次のファイルへ移った
        registry.set_showing(&first, A2);

        assert_eq!(
            registry.claim(A2, open(&[&first])),
            Claim::Existing(first.clone())
        );
        // a1.zip はもうどこにも出ていないので、新しいウィンドウを作る。元のラベルは使用中
        assert_eq!(
            registry.claim(A1, open(&[&first])),
            Claim::New(format!("{first}-2"))
        );
    }

    #[test]
    fn a_new_window_skips_every_label_that_is_in_use() {
        let registry = ViewerRegistry::default();
        let base = viewer_label(A1);
        let second = format!("{base}-2");
        registry.set_showing(&base, A2);
        registry.set_showing(&second, A2);

        assert_eq!(
            registry.claim(A1, open(&[&base, &second])),
            Claim::New(format!("{base}-3"))
        );
    }

    #[test]
    fn a_closed_window_no_longer_answers_for_its_file() {
        let registry = ViewerRegistry::default();
        let label = viewer_label(A1);
        registry.set_showing(&label, A1);

        // ウィンドウは閉じられた
        assert_eq!(registry.claim(A1, open(&[])), Claim::New(label));
    }

    #[test]
    fn opening_the_same_file_twice_in_a_row_asks_for_the_same_label() {
        let registry = ViewerRegistry::default();
        // 1 回目のウィンドウがまだ作られていないうちに、もう一度開く
        let first = registry.claim(A1, open(&[]));
        let second = registry.claim(A1, open(&[]));
        assert_eq!(first, second);
    }

    #[test]
    fn a_window_being_created_already_answers_for_its_file() {
        let registry = ViewerRegistry::default();
        let Claim::New(label) = registry.claim(A1, open(&[])) else {
            panic!("expected a new window");
        };
        // ウィンドウはできたが、中のページはまだ表示中のファイルを知らせていない
        assert_eq!(registry.claim(A1, open(&[&label])), Claim::Existing(label));
    }

    #[test]
    fn a_window_being_created_keeps_its_claim_while_other_files_are_opened() {
        let registry = ViewerRegistry::default();
        // a1.zip と a2.zip をまとめて開く。a2.zip を尋ねた時点では、a1.zip のウィンドウはまだできていない
        let Claim::New(first) = registry.claim(A1, open(&[])) else {
            panic!("expected a new window");
        };
        let Claim::New(second) = registry.claim(A2, open(&[])) else {
            panic!("expected a new window");
        };
        assert_ne!(first, second);

        // どちらのウィンドウもできた。中のページは、まだ表示中のファイルを知らせていない
        let both = open(&[&first, &second]);
        assert_eq!(registry.claim(A1, &both), Claim::Existing(first));
        assert_eq!(registry.claim(A2, &both), Claim::Existing(second));
    }

    #[test]
    fn a_window_that_was_never_created_can_be_asked_for_again_with_the_same_label() {
        let registry = ViewerRegistry::default();
        let first = registry.claim(A1, open(&[]));
        // 作成に失敗した。そのあいだに別のファイルも開かれている
        registry.claim(A2, open(&[]));
        assert_eq!(registry.claim(A1, open(&[])), first);
    }

    #[test]
    fn a_closed_window_is_forgotten_even_if_it_never_reported_its_file() {
        let registry = ViewerRegistry::default();
        let Claim::New(label) = registry.claim(A1, open(&[])) else {
            panic!("expected a new window");
        };
        // ウィンドウはできて（ここで作成待ちが解ける）、何も知らせないまま閉じられた
        assert_eq!(
            registry.claim(A2, open(&[&label])),
            Claim::New(viewer_label(A2))
        );
        assert_eq!(registry.claim(A1, open(&[])), Claim::New(label));
    }

    #[test]
    fn a_window_that_reported_its_file_is_no_longer_waiting_to_be_created() {
        let registry = ViewerRegistry::default();
        let Claim::New(label) = registry.claim(A1, open(&[])) else {
            panic!("expected a new window");
        };
        // ウィンドウができて a1.zip を知らせ、a2.zip へ移ってから閉じられた。
        // そのあいだ、ほかのファイルは開かれていない（台帳はウィンドウの存在を一度も見ていない）
        registry.set_showing(&label, A1);
        registry.set_showing(&label, A2);

        // 閉じたウィンドウなので、a2.zip は自分のラベルで新しく開く
        assert_eq!(registry.claim(A2, open(&[])), Claim::New(viewer_label(A2)));
    }

    #[test]
    fn a_label_handed_out_for_one_file_is_not_handed_out_for_another() {
        let registry = ViewerRegistry::default();
        // ハッシュが同じになる 2 つのパス
        let (x, y) = ("/m/Aa.zip", "/m/BB.zip");
        assert_eq!(viewer_label(x), viewer_label(y));

        let Claim::New(for_x) = registry.claim(x, open(&[])) else {
            panic!("expected a new window");
        };
        // x のウィンドウができる前に y を開く
        let Claim::New(for_y) = registry.claim(y, open(&[])) else {
            panic!("expected a new window");
        };
        assert_ne!(for_x, for_y);
    }

    #[test]
    fn two_windows_showing_the_same_file_answer_with_a_stable_choice() {
        let registry = ViewerRegistry::default();
        let labels: Vec<String> = (0..20).map(|n| format!("viewer-{n:02}")).collect();
        for label in labels.iter().rev() {
            registry.set_showing(label, A2);
        }
        let refs: Vec<&str> = labels.iter().map(String::as_str).collect();
        assert_eq!(
            registry.claim(A2, open(&refs)),
            Claim::Existing("viewer-00".into())
        );
    }

    #[test]
    fn a_window_that_exists_is_preferred_over_one_still_being_created() {
        let registry = ViewerRegistry::default();
        // a2.zip の新しいウィンドウを頼んだが、まだできていない
        let Claim::New(pending) = registry.claim(A2, open(&[])) else {
            panic!("expected a new window");
        };
        // そのあいだに、別のウィンドウが前後移動で a2.zip へ移ってきた
        registry.set_showing("viewer-000", A2);
        assert!("viewer-000" < pending.as_str());
        registry.set_showing("viewer-zzz", A2);

        assert_eq!(
            registry.claim(A2, open(&["viewer-zzz"])),
            Claim::Existing("viewer-zzz".into())
        );
    }
}
