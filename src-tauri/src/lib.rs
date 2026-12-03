use tauri_plugin_sql::{Migration, MigrationKind};

/// Must match DB_URL in src/data/sqliteStore.ts. The file lives in the OS
/// app-config dir (e.g. ~/Library/Application Support/com.ganttdammit.app/).
const DB_URL: &str = "sqlite:ganttdammit.db";

/// Append-only: never edit a migration that has shipped; add a new one.
fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "init: projects, tasks, task_links",
            sql: include_str!("../migrations/0001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "tasks.owner",
            sql: include_str!("../migrations/0002_task_owner.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "tasks.planned_start",
            sql: include_str!("../migrations/0003_task_planned_start.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "tasks.color",
            sql: include_str!("../migrations/0004_task_color.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "tasks.progress_before",
            sql: include_str!("../migrations/0005_task_progress_before.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "tasks.done_snapshot",
            sql: include_str!("../migrations/0006_task_done_snapshot.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "projects.calendar, tasks.region",
            sql: include_str!("../migrations/0007_regions.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "tasks.baseline_start, baseline_end, pinned",
            sql: include_str!("../migrations/0008_baseline_pinned.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "tasks.baseline_at",
            sql: include_str!("../migrations/0009_baseline_at.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations())
                .build(),
        )
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
