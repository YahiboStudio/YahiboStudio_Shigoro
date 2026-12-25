// Windows のリリース版で、黒い画面（コンソール）を出さない
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    shigoro_lib::run()
}
