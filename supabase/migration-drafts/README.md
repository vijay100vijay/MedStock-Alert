# Archived migration source variants

These files are retained for audit and recovery. They are **not** in the executable `supabase/migrations` directory and must not be applied automatically.

The canonical migration directory has been reconstructed from the active MedStock Supabase project's `supabase_migrations.schema_migrations` records. It contains one SQL file for each applied version, using the exact deployed version and name.

The previous source files are preserved unchanged because some filenames did not match the database's applied version and four source files differed from the SQL recorded as applied. Review them before creating a new migration. Never edit an already-applied migration to deliver a new schema change.
