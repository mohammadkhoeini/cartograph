export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Row<T extends Record<string, unknown>> = T & { id: string; organization_id: string; created_at: string };
type Table<T extends Record<string, unknown>> = {
  Row: Row<T>;
  Insert: Partial<Row<T>> & Pick<Row<T>, "organization_id">;
  Update: Partial<Row<T>>;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      organizations: { Row: { id: string; name: string; created_at: string }; Insert: { id: string; name: string }; Update: { name?: string }; Relationships: [] };
      projects: Table<{ name: string; repository_url: string }>;
      analyses: {
        Row: Row<{ project_id: string; status: "queued" | "running" | "complete" | "failed"; started_at: string | null; completed_at: string | null; stage: string; stage_message: string; commit_sha: string | null; coverage: Json | null; failure_stage: string | null; failure_reason: string | null }>;
        Insert: Partial<Row<{ project_id: string; status: "queued" | "running" | "complete" | "failed"; started_at: string | null; completed_at: string | null; stage: string; stage_message: string; commit_sha: string | null; coverage: Json | null; failure_stage: string | null; failure_reason: string | null }>> & Pick<Row<{ project_id: string; status: "queued" | "running" | "complete" | "failed"; started_at: string | null; completed_at: string | null; stage: string; stage_message: string; commit_sha: string | null; coverage: Json | null; failure_stage: string | null; failure_reason: string | null }>, "organization_id">;
        Update: Partial<Row<{ project_id: string; status: "queued" | "running" | "complete" | "failed"; started_at: string | null; completed_at: string | null; stage: string; stage_message: string; commit_sha: string | null; coverage: Json | null; failure_stage: string | null; failure_reason: string | null }>>;
        Relationships: [{ foreignKeyName: "analyses_project_id_organization_id_fkey"; columns: ["project_id", "organization_id"]; isOneToOne: false; referencedRelation: "projects"; referencedColumns: ["id", "organization_id"] }];
      };
      files: Table<{ project_id: string; analysis_id: string | null; path: string; language: string | null; folder: string; lines: number; content_hash: string | null; module_kind: string; role: string | null; fan_in: number; fan_out: number }>;
      edges: Table<{ project_id: string; analysis_id: string | null; source_file_id: string; target_file_id: string; kind: string }>;
      routes: Table<{ project_id: string; file_id: string; method: string; path: string }>;
      explanations: Table<{ file_id: string | null; content: string; cache_key: string; scope: "file" | "folder"; scope_path: string; shown_paths: Json | null; shown_evidence: string | null; prompt_version: string }>;
      file_roles: Table<{ file_id: string; role: string; content_hash: string; model: string; cache_key: string | null }>;
      evaluation_cache: Table<{ cache_key: string; result: Json }>;
      insights: Table<{ project_id: string; content: string }>;
      analysis_channels: {
        Row: { analysis_id: string; topic: string };
        Insert: { analysis_id: string; topic: string };
        Update: Partial<{ analysis_id: string; topic: string }>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
