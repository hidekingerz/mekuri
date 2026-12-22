//! 最近開いたフォルダの一覧（settings.json の `recentFolders`）へ、開いた記録を足す。
//!
//! 一覧は 1 つのキーに置いてある。ウィンドウごとに「読んで、1 件足して、書き戻す」と、
//! 2 つのビューワーが同時に記録したときに、あとから書いたほうが先の記録を消す。
//! 記録は `Recorder` に集め、読んでから書くまでを 1 件ずつ行う。

use std::sync::{Mutex, PoisonError};

use serde_json::{json, Value};

/// 一覧に残す件数
pub const LIMIT: usize = 10;

/// 保存された一覧 saved に、folder の file を opened_at（ミリ秒）に開いた記録を足した一覧。
/// 記録は先頭に置き、同じフォルダの前の記録は除き、`LIMIT` 件までにする。
/// 一覧でない値は空として扱い、形の違う項目は捨てる（フロントの parseRecentFolders と同じ）。
pub fn add(saved: Option<&Value>, folder: &str, file: &str, opened_at: i64) -> Value {
    let rest = saved
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|entry| is_entry(entry) && entry["folder"] != folder);
    let opened = json!({ "folder": folder, "file": file, "openedAt": opened_at });
    Value::Array(
        std::iter::once(opened)
            .chain(rest.cloned())
            .take(LIMIT)
            .collect(),
    )
}

fn is_entry(value: &Value) -> bool {
    value["folder"].is_string() && value["file"].is_string() && value["openedAt"].is_number()
}

/// 記録を 1 件ずつ行う。読んでから書くまでのあいだに、別の記録を割り込ませない。
#[derive(Default)]
pub struct Recorder {
    lock: Mutex<()>,
}

impl Recorder {
    /// load で読んだ一覧に記録を足し、save で書き戻す。
    pub fn record(
        &self,
        folder: &str,
        file: &str,
        opened_at: i64,
        load: impl FnOnce() -> Option<Value>,
        save: impl FnOnce(Value),
    ) {
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        save(add(load().as_ref(), folder, file, opened_at));
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::thread;
    use std::time::Duration;

    use super::*;

    fn entry(folder: &str, file: &str, opened_at: i64) -> Value {
        json!({ "folder": folder, "file": file, "openedAt": opened_at })
    }

    fn folders(list: &Value) -> Vec<&str> {
        list.as_array()
            .unwrap()
            .iter()
            .map(|e| e["folder"].as_str().unwrap())
            .collect()
    }

    #[test]
    fn add_starts_a_list_when_nothing_is_saved() {
        assert_eq!(
            add(None, "/m/A", "/m/A/vol1.zip", 100),
            json!([entry("/m/A", "/m/A/vol1.zip", 100)])
        );
    }

    #[test]
    fn add_puts_the_opened_folder_first() {
        let saved = json!([entry("/m/A", "/m/A/a.zip", 1)]);
        assert_eq!(
            add(Some(&saved), "/m/B", "/m/B/b.zip", 2),
            json!([
                entry("/m/B", "/m/B/b.zip", 2),
                entry("/m/A", "/m/A/a.zip", 1)
            ])
        );
    }

    #[test]
    fn add_moves_a_folder_opened_again_to_the_front_with_its_new_file_and_time() {
        let saved = json!([
            entry("/m/B", "/m/B/x.zip", 2),
            entry("/m/A", "/m/A/vol1.zip", 1)
        ]);
        assert_eq!(
            add(Some(&saved), "/m/A", "/m/A/vol2.zip", 3),
            json!([
                entry("/m/A", "/m/A/vol2.zip", 3),
                entry("/m/B", "/m/B/x.zip", 2)
            ])
        );
    }

    #[test]
    fn add_orders_by_recording_not_by_the_clock() {
        // 時計が戻ったあとに開いても、開いたばかりのフォルダが先頭
        let saved = json!([entry("/m/A", "/m/A/a.zip", 2000)]);
        let list = add(Some(&saved), "/m/B", "/m/B/b.zip", 1000);
        assert_eq!(folders(&list), ["/m/B", "/m/A"]);
    }

    #[test]
    fn add_keeps_the_newest_entries_up_to_the_limit() {
        let mut list = Value::Null;
        for i in 0..=10 {
            list = add(Some(&list), &format!("/m/{i}"), &format!("/m/{i}/a.zip"), i);
        }
        let kept = folders(&list);
        assert_eq!(kept.len(), 10);
        assert_eq!(kept[0], "/m/10");
        assert_eq!(kept[9], "/m/1");
    }

    #[test]
    fn add_treats_a_value_that_is_not_a_list_as_empty() {
        for saved in [json!({ "a": 1 }), json!("x"), json!(3), Value::Null] {
            assert_eq!(
                add(Some(&saved), "/m/A", "/m/A/a.zip", 1),
                json!([entry("/m/A", "/m/A/a.zip", 1)])
            );
        }
    }

    #[test]
    fn add_drops_entries_with_a_missing_or_wrongly_typed_field() {
        let good = entry("/m/B", "/m/B/b.zip", 1);
        let saved = json!([
            { "folder": 1, "file": "/m/C/c.zip", "openedAt": 1 },
            { "folder": "/m/C", "file": 1, "openedAt": 1 },
            { "folder": "/m/C", "file": "/m/C/c.zip", "openedAt": "1" },
            { "folder": "/m/C", "file": "/m/C/c.zip" },
            null,
            "x",
            good.clone(),
        ]);
        assert_eq!(
            add(Some(&saved), "/m/A", "/m/A/a.zip", 2),
            json!([entry("/m/A", "/m/A/a.zip", 2), good])
        );
    }

    #[test]
    fn add_keeps_an_entry_whose_time_is_not_an_integer() {
        // フロントの parseRecentFolders は数であれば通す
        let saved = json!([{ "folder": "/m/B", "file": "/m/B/b.zip", "openedAt": 1.5 }]);
        assert_eq!(
            folders(&add(Some(&saved), "/m/A", "/m/A/a.zip", 2)),
            ["/m/A", "/m/B"]
        );
    }

    #[test]
    fn add_does_not_count_dropped_entries_toward_the_limit() {
        let mut saved = vec![json!("broken"); 12];
        saved.push(entry("/m/B", "/m/B/b.zip", 1));
        assert_eq!(
            folders(&add(Some(&Value::Array(saved)), "/m/A", "/m/A/a.zip", 2)),
            ["/m/A", "/m/B"]
        );
    }

    #[test]
    fn recorder_keeps_every_folder_recorded_at_the_same_time() {
        let recorder = Arc::new(Recorder::default());
        let saved = Arc::new(Mutex::new(None::<Value>));
        let handles: Vec<_> = (0..8)
            .map(|i| {
                let recorder = Arc::clone(&recorder);
                let saved = Arc::clone(&saved);
                thread::spawn(move || {
                    recorder.record(
                        &format!("/m/{i}"),
                        &format!("/m/{i}/a.zip"),
                        i,
                        || {
                            let read = saved.lock().unwrap().clone();
                            // 読んでから書くまでに、ほかの記録が割り込む隙を作る
                            thread::sleep(Duration::from_millis(5));
                            read
                        },
                        |list| {
                            // 読むあいだだけの鍵では、ここで別の記録が読み、古い一覧に足してしまう
                            thread::sleep(Duration::from_millis(5));
                            *saved.lock().unwrap() = Some(list);
                        },
                    );
                })
            })
            .collect();
        for handle in handles {
            handle.join().unwrap();
        }

        let list = saved.lock().unwrap().clone().unwrap();
        let mut kept = folders(&list);
        kept.sort_unstable();
        assert_eq!(
            kept,
            ["/m/0", "/m/1", "/m/2", "/m/3", "/m/4", "/m/5", "/m/6", "/m/7"]
        );
    }
}
