//! ビューワーウィンドウが、いまどのファイルを表示しているかの控え。
//! ビューワーは同じウィンドウのまま前後のファイルへ移れるので、ウィンドウのラベル（開いたときの
//! パスから作る）では「このファイルはもう開いているか」を判定できない。Tauri に依存しない。

use std::collections::HashMap;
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
    /// ウィンドウのラベル → 表示中のファイルのパス
    showing: Mutex<HashMap<String, String>>,
}

impl ViewerRegistry {
    /// label のウィンドウが path を表示していることを覚える（開いたとき、前後のファイルへ移ったとき）。
    pub fn set_showing(&self, label: &str, path: &str) {
        if let Ok(mut showing) = self.showing.lock() {
            showing.insert(label.to_string(), path.to_string());
        }
    }

    /// path を開くときに、既存のウィンドウを使うか、新しく作るかを決める。
    /// is_open は、そのラベルのウィンドウがいま存在するかを返す。閉じたウィンドウの控えは捨てる。
    /// 新しく作る場合は、作る前からそのラベルで path を覚えておく（続けて同じファイルを開いても、
    /// 同じラベルになって 2 枚目が作られない）。
    pub fn claim(&self, path: &str, is_open: impl Fn(&str) -> bool) -> Claim {
        let Ok(mut showing) = self.showing.lock() else {
            return Claim::New(viewer_label(path));
        };
        showing.retain(|label, _| is_open(label));

        let mut labels: Vec<&String> = showing
            .iter()
            .filter(|(_, shown)| shown.as_str() == path)
            .map(|(label, _)| label)
            .collect();
        labels.sort();
        if let Some(label) = labels.first() {
            return Claim::Existing((*label).clone());
        }

        // このファイルから開いたウィンドウが、別のファイルへ移って残っていることがある。
        // そのラベルは使えないので、空いている番号を付ける
        let base = viewer_label(path);
        let mut label = base.clone();
        let mut number = 2;
        while is_open(&label) {
            label = format!("{base}-{number}");
            number += 1;
        }
        showing.insert(label.clone(), path.to_string());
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
    fn two_windows_showing_the_same_file_answer_with_a_stable_choice() {
        let registry = ViewerRegistry::default();
        registry.set_showing("viewer-b", A2);
        registry.set_showing("viewer-a", A2);

        let all = open(&["viewer-a", "viewer-b"]);
        assert_eq!(registry.claim(A2, &all), Claim::Existing("viewer-a".into()));
        assert_eq!(registry.claim(A2, &all), Claim::Existing("viewer-a".into()));
    }
}
