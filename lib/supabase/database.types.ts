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
        Row: Row<{ project_id: string; status: "queued" | "running" | "complete" | "failed"; started_at: string | null; completed_at: string | null }>;
        Insert: Partial<Row<{ project_id: string; status: "queued" | "running" | "complete" | "failed"; started_at: string | null; completed_at: string | null }>> & Pick<Row<{ project_id: string; status: "queued" | "running" | "complete" | "failed"; started_at: string | null; completed_at: string | null }>, "organization_id">;
        Update: Partial<Row<{ project_id: string; status: "queued" | "running" | "complete" | "failed"; started_at: string | null; completed_at: string | null }>>;
        Relationships: [{ foreignKeyName: "analyses_project_id_organization_id_fkey"; columns: ["project_id", "organization_id"]; isOneToOne: false; referencedRelation: "projects"; referencedColumns: ["id", "organization_id"] }];
      };
      files: Table<{ project_id: string; path: string; language: string | null }>;
      edges: Table<{ project_id: string; source_file_id: string; target_file_id: string; kind: string }>;
      routes: Table<{ project_id: string; file_id: string; method: string; path: string }>;
      explanations: Table<{ file_id: string; content: string; cache_key: string }>;
      file_roles: Table<{ file_id: string; role: string }>;
      insights: Table<{ project_id: string; content: string }>;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
