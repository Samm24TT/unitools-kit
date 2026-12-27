export type Json =
  string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1";
  };
  public: {
    Tables: {
      email_deliveries: {
        Row: {
          accepted_at: string | null;
          attempts: number;
          created_at: string;
          deadline: string;
          delivered_at: string | null;
          first_attempt_at: string | null;
          id: string;
          last_attempt_at: string | null;
          lease_expires_at: string | null;
          lease_token: string | null;
          next_attempt_at: string | null;
          owner_id: string;
          payload: NonNullable<Json>;
          provider_message_id: string | null;
          recipient_hash: string;
          report_id: string;
          request_sha256: string | null;
          scheduled_for: string;
          status: string;
          status_reason: string | null;
          uncertain: boolean;
          unsubscribe_token_hash: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          attempts?: number;
          created_at?: string;
          deadline: string;
          delivered_at?: string | null;
          first_attempt_at?: string | null;
          id?: string;
          last_attempt_at?: string | null;
          lease_expires_at?: string | null;
          lease_token?: string | null;
          next_attempt_at?: string | null;
          owner_id: string;
          payload: NonNullable<Json>;
          provider_message_id?: string | null;
          recipient_hash: string;
          report_id: string;
          request_sha256?: string | null;
          scheduled_for: string;
          status?: string;
          status_reason?: string | null;
          uncertain?: boolean;
          unsubscribe_token_hash?: string | null;
          updated_at?: string;
        };
        Update: {
          accepted_at?: string | null;
          attempts?: number;
          created_at?: string;
          deadline?: string;
          delivered_at?: string | null;
          first_attempt_at?: string | null;
          id?: string;
          last_attempt_at?: string | null;
          lease_expires_at?: string | null;
          lease_token?: string | null;
          next_attempt_at?: string | null;
          owner_id?: string;
          payload?: NonNullable<Json>;
          provider_message_id?: string | null;
          recipient_hash?: string;
          report_id?: string;
          request_sha256?: string | null;
          scheduled_for?: string;
          status?: string;
          status_reason?: string | null;
          uncertain?: boolean;
          unsubscribe_token_hash?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_deliveries_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "email_deliveries_owner_id_report_id_fkey";
            columns: ["owner_id", "report_id"];
            isOneToOne: false;
            referencedRelation: "weekly_reports";
            referencedColumns: ["owner_id", "id"];
          },
        ];
      };
      planner_events: {
        Row: {
          created_at: string;
          description: string | null;
          ends_at: string;
          id: string;
          is_time_exception: boolean;
          kind: string;
          owner_id: string;
          revision: number;
          series_ends_at: string | null;
          series_id: string | null;
          series_index: number | null;
          series_starts_at: string | null;
          starts_at: string;
          subject_id: string | null;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          ends_at: string;
          id?: string;
          is_time_exception?: never;
          kind?: string;
          owner_id?: string;
          revision?: number;
          series_ends_at?: string | null;
          series_id?: string | null;
          series_index?: number | null;
          series_starts_at?: string | null;
          starts_at: string;
          subject_id?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          ends_at?: string;
          id?: string;
          is_time_exception?: never;
          kind?: string;
          owner_id?: string;
          revision?: number;
          series_ends_at?: string | null;
          series_id?: string | null;
          series_index?: number | null;
          series_starts_at?: string | null;
          starts_at?: string;
          subject_id?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "planner_events_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "planner_events_subject_fk";
            columns: ["owner_id", "subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["owner_id", "id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          deletion_requested_at: string | null;
          reporting_timezone_schedule: NonNullable<Json>;
          timezone: string;
          updated_at: string;
          user_id: string;
          weekly_email_consented_at: string | null;
          weekly_email_enabled: boolean;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deletion_requested_at?: string | null;
          reporting_timezone_schedule?: NonNullable<Json>;
          timezone?: string;
          updated_at?: string;
          user_id: string;
          weekly_email_consented_at?: string | null;
          weekly_email_enabled?: boolean;
        };
        Update: {
          created_at?: string;
          deletion_requested_at?: string | null;
          reporting_timezone_schedule?: NonNullable<Json>;
          timezone?: string;
          updated_at?: string;
          user_id?: string;
          weekly_email_consented_at?: string | null;
          weekly_email_enabled?: boolean;
        };
        Relationships: [];
      };
      subjects: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          owner_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          owner_id?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subjects_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
        ];
      };
      task_history: {
        Row: {
          completed_at: string | null;
          deleted_at: string | null;
          due_at: string | null;
          event_kind: string;
          id: string;
          occurred_at: string;
          owner_id: string;
          previous_status: string | null;
          priority: number;
          revision: number;
          status: string;
          subject_id_at_event: string | null;
          task_id: string;
        };
        ComputedFields: never;
        Insert: {
          completed_at?: string | null;
          deleted_at?: string | null;
          due_at?: string | null;
          event_kind: string;
          id?: string;
          occurred_at: string;
          owner_id: string;
          previous_status?: string | null;
          priority: number;
          revision: number;
          status: string;
          subject_id_at_event?: string | null;
          task_id: string;
        };
        Update: {
          completed_at?: string | null;
          deleted_at?: string | null;
          due_at?: string | null;
          event_kind?: string;
          id?: string;
          occurred_at?: string;
          owner_id?: string;
          previous_status?: string | null;
          priority?: number;
          revision?: number;
          status?: string;
          subject_id_at_event?: string | null;
          task_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_history_owner_id_task_id_fkey";
            columns: ["owner_id", "task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["owner_id", "id"];
          },
        ];
      };
      tasks: {
        Row: {
          completed_at: string | null;
          created_at: string;
          deleted_at: string | null;
          description: string | null;
          due_at: string | null;
          id: string;
          owner_id: string;
          priority: number;
          revision: number;
          status: string;
          subject_id: string | null;
          title: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          completed_at?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          description?: string | null;
          due_at?: string | null;
          id?: string;
          owner_id?: string;
          priority?: number;
          revision?: number;
          status?: string;
          subject_id?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Update: {
          completed_at?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          description?: string | null;
          due_at?: string | null;
          id?: string;
          owner_id?: string;
          priority?: number;
          revision?: number;
          status?: string;
          subject_id?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "tasks_owner_id_subject_id_fkey";
            columns: ["owner_id", "subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["owner_id", "id"];
          },
        ];
      };
      weekly_reports: {
        Row: {
          finalized_at: string;
          id: string;
          local_end_date: string;
          local_start_date: string;
          metrics: NonNullable<Json>;
          metrics_version: number;
          owner_id: string;
          period_end: string;
          period_start: string;
          reporting_timezone: string;
        };
        ComputedFields: never;
        Insert: {
          finalized_at?: string;
          id?: string;
          local_end_date: string;
          local_start_date: string;
          metrics: NonNullable<Json>;
          metrics_version: number;
          owner_id: string;
          period_end: string;
          period_start: string;
          reporting_timezone: string;
        };
        Update: {
          finalized_at?: string;
          id?: string;
          local_end_date?: string;
          local_start_date?: string;
          metrics?: NonNullable<Json>;
          metrics_version?: number;
          owner_id?: string;
          period_end?: string;
          period_start?: string;
          reporting_timezone?: string;
        };
        Relationships: [
          {
            foreignKeyName: "weekly_reports_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      claim_report_emails: {
        Args: { max_count?: number; run_token: string };
        Returns: {
          attempt: number;
          delivery_id: string;
          idempotency_key: string;
          lease_token: string;
          payload: Json;
          recipient: string;
          request_sha256: string;
        }[];
      };
      complete_report_email: {
        Args: {
          delivery_id: string;
          lease_token: string;
          outcome: string;
          provider_message_id?: string;
        };
        Returns: boolean;
      };
      create_planner_series: {
        Args: { new_series_id: string; occurrences: Json };
        Returns: number;
      };
      get_my_report: { Args: { period_at: string }; Returns: Json };
      list_my_reports: {
        Args: { before_start?: string; max_count?: number };
        Returns: {
          finalized_at: string;
          id: string;
          local_end_date: string;
          local_start_date: string;
          metrics: NonNullable<Json>;
          metrics_version: number;
          owner_id: string;
          period_end: string;
          period_start: string;
          reporting_timezone: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "weekly_reports";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      prepare_report_email: {
        Args: {
          delivery_id: string;
          lease_token: string;
          request_sha256: string;
          unsubscribe_token_hash: string;
        };
        Returns: boolean;
      };
      record_report_email_event: {
        Args: { event: string; provider_message_id: string };
        Returns: boolean;
      };
      remove_planner_series: {
        Args: { target_series_id: string; targets: Json };
        Returns: number;
      };
      remove_subject: { Args: { subject_id: string }; Returns: undefined };
      remove_task: { Args: { task_id: string }; Returns: undefined };
      set_profile_timezone: {
        Args: { new_timezone: string };
        Returns: undefined;
      };
      transition_task: {
        Args: {
          expected_revision: number;
          target_status: string;
          task_id: string;
        };
        Returns: number;
      };
      unsubscribe_report_emails: { Args: { token: string }; Returns: undefined };
      update_planner_series: {
        Args: { changes: Json; target_series_id: string };
        Returns: number;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
