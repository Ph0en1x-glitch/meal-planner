export interface MigrationFile { name: string; checksum: string }
export interface AppliedMigration { name: string; checksum: string | null }
export interface MigrationPlan { backfill: string[]; mismatched: string[]; missing: string[]; pending: string[] }
export declare function sha256(text: string): string;
export declare function planMigrations(files: MigrationFile[], applied: AppliedMigration[]): MigrationPlan;
export declare function deployProblem(body: unknown): string | null;
