export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      admin_audit: {
        Row: {
          action: string;
          admin_id: string;
          created_at: string;
          detail: NonNullable<Json>;
          id: number;
          shop_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          admin_id: string;
          created_at?: string;
          detail?: NonNullable<Json>;
          id?: never;
          shop_id?: string | null;
        };
        Update: {
          action?: string;
          admin_id?: string;
          created_at?: string;
          detail?: NonNullable<Json>;
          id?: never;
          shop_id?: string | null;
        };
        Relationships: [];
      };
      admin_users: {
        Row: {
          created_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      app_users: {
        Row: {
          consent_at: string | null;
          created_at: string;
          first_name: string | null;
          id: string;
          language: string;
          telegram_id: number;
          username: string | null;
        };
        ComputedFields: never;
        Insert: {
          consent_at?: string | null;
          created_at?: string;
          first_name?: string | null;
          id: string;
          language?: string;
          telegram_id: number;
          username?: string | null;
        };
        Update: {
          consent_at?: string | null;
          created_at?: string;
          first_name?: string | null;
          id?: string;
          language?: string;
          telegram_id?: number;
          username?: string | null;
        };
        Relationships: [];
      };
      cash_closings: {
        Row: {
          business_date: string;
          closed_at: string;
          closed_by: string | null;
          counted_khr_minor: number;
          counted_usd_minor: number;
          diff_khr_minor: number | null;
          diff_usd_minor: number | null;
          expected_khr_minor: number;
          expected_usd_minor: number;
          id: string;
          note: string | null;
          shop_id: string;
        };
        ComputedFields: never;
        Insert: {
          business_date: string;
          closed_at?: string;
          closed_by?: string | null;
          counted_khr_minor: number;
          counted_usd_minor: number;
          diff_khr_minor?: never;
          diff_usd_minor?: never;
          expected_khr_minor: number;
          expected_usd_minor: number;
          id?: string;
          note?: string | null;
          shop_id: string;
        };
        Update: {
          business_date?: string;
          closed_at?: string;
          closed_by?: string | null;
          counted_khr_minor?: number;
          counted_usd_minor?: number;
          diff_khr_minor?: never;
          diff_usd_minor?: never;
          expected_khr_minor?: number;
          expected_usd_minor?: number;
          id?: string;
          note?: string | null;
          shop_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cash_closings_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "app_users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cash_closings_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
        ];
      };
      events: {
        Row: {
          created_at: string;
          id: number;
          name: string;
          props: NonNullable<Json>;
          shop_id: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: never;
          name: string;
          props?: NonNullable<Json>;
          shop_id?: string | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          id?: never;
          name?: string;
          props?: NonNullable<Json>;
          shop_id?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "events_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "events_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "app_users";
            referencedColumns: ["id"];
          },
        ];
      };
      items: {
        Row: {
          name_km: string;
          category: string;
          visual: string;
          photo_url: string | null;
          frequently_sold: boolean;
          verified: boolean;

          active: boolean;
          aliases: string[];
          cost_minor: number | null;
          created_at: string;
          currency: string;
          id: string;
          low_stock_threshold: number;
          name: string;
          price_minor: number;
          shop_id: string;
          stock_qty: number;
          track_stock: boolean;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          name_km?: string;
          category?: string;
          visual?: string;
          photo_url?: string | null;
          frequently_sold?: boolean;
          verified?: boolean;

          active?: boolean;
          aliases?: string[];
          cost_minor?: number | null;
          created_at?: string;
          currency?: string;
          id?: string;
          low_stock_threshold?: number;
          name: string;
          price_minor: number;
          shop_id: string;
          stock_qty?: number;
          track_stock?: boolean;
          updated_at?: string;
        };
        Update: {
          name_km?: string;
          category?: string;
          visual?: string;
          photo_url?: string | null;
          frequently_sold?: boolean;
          verified?: boolean;

          active?: boolean;
          aliases?: string[];
          cost_minor?: number | null;
          created_at?: string;
          currency?: string;
          id?: string;
          low_stock_threshold?: number;
          name?: string;
          price_minor?: number;
          shop_id?: string;
          stock_qty?: number;
          track_stock?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "items_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
        ];
      };
      onboarding_progress: {
        Row: {
          data: NonNullable<Json>;
          flow: string;
          started_at: string;
          step: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          data?: NonNullable<Json>;
          flow?: string;
          started_at?: string;
          step: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          data?: NonNullable<Json>;
          flow?: string;
          started_at?: string;
          step?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "onboarding_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "app_users";
            referencedColumns: ["id"];
          },
        ];
      };
      plans: {
        Row: {
          id: string;
          name: string;
          price_usd_cents: number;
        };
        ComputedFields: never;
        Insert: {
          id: string;
          name: string;
          price_usd_cents: number;
        };
        Update: {
          id?: string;
          name?: string;
          price_usd_cents?: number;
        };
        Relationships: [];
      };
      sale_items: {
        Row: {
          discount_minor: number;
          id: string;
          item_id: string | null;
          line_cost_minor: number | null;
          line_net_minor: number | null;
          line_total_minor: number | null;
          name: string;
          qty: number;
          sale_id: string;
          shop_id: string;
          unit_cost_minor: number | null;
          unit_price_minor: number;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          item_id?: string | null;
          line_cost_minor?: never;
          line_total_minor?: never;
          line_net_minor?: never;
          discount_minor?: number;
          name: string;
          qty: number;
          sale_id: string;
          shop_id: string;
          unit_cost_minor?: number | null;
          unit_price_minor: number;
        };
        Update: {
          id?: string;
          item_id?: string | null;
          line_cost_minor?: never;
          line_total_minor?: never;
          line_net_minor?: never;
          discount_minor?: number;
          name?: string;
          qty?: number;
          sale_id?: string;
          shop_id?: string;
          unit_cost_minor?: number | null;
          unit_price_minor?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sale_items_shop_id_item_id_fkey";
            columns: ["shop_id", "item_id"];
            isOneToOne: false;
            referencedRelation: "items";
            referencedColumns: ["shop_id", "id"];
          },
          {
            foreignKeyName: "sale_items_shop_id_sale_id_fkey";
            columns: ["shop_id", "sale_id"];
            isOneToOne: false;
            referencedRelation: "sales";
            referencedColumns: ["shop_id", "id"];
          },
        ];
      };
      sales: {
        Row: {
          business_date: string | null;
          change_currency: string | null;
          change_minor: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          currency_paid: string | null;
          exchange_rate: number;
          id: string;
          note: string | null;
          paid_minor: number | null;
          payment_method: string;
          refund_business_date: string | null;
          refund_reason: string | null;
          refund_restocked: boolean | null;
          refunded_at: string | null;
          shop_id: string;
          status: string;
          total_minor: number;
          void_reason: string | null;
          voided_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          business_date?: never;
          change_currency?: string | null;
          change_minor?: number;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          currency_paid?: string | null;
          exchange_rate: number;
          id: string;
          note?: string | null;
          paid_minor?: number | null;
          payment_method?: string;
          refund_business_date?: never;
          refund_reason?: string | null;
          refund_restocked?: boolean | null;
          refunded_at?: string | null;
          shop_id: string;
          status?: string;
          total_minor: number;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Update: {
          business_date?: never;
          change_currency?: string | null;
          change_minor?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          currency_paid?: string | null;
          exchange_rate?: number;
          id?: string;
          note?: string | null;
          paid_minor?: number | null;
          payment_method?: string;
          refund_business_date?: never;
          refund_reason?: string | null;
          refund_restocked?: boolean | null;
          refunded_at?: string | null;
          shop_id?: string;
          status?: string;
          total_minor?: number;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "sales_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "app_users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
        ];
      };
      shop_members: {
        Row: {
          joined_at: string;
          role: string;
          shop_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          joined_at?: string;
          role?: string;
          shop_id: string;
          user_id: string;
        };
        Update: {
          joined_at?: string;
          role?: string;
          shop_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shop_members_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shop_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "app_users";
            referencedColumns: ["id"];
          },
        ];
      };
      shops: {
        Row: {
          invoice_template: Json;
          base_currency: string;
          created_at: string;
          default_exchange_rate: number;
          digest_enabled: boolean;
          id: string;
          join_code: string;
          language: string;
          name: string;
          onboarding_completed_at: string | null;
          owner_id: string;
          plan: string;
          plan_expires_at: string;
          report_hour: number;
          shop_type: string | null;
          voice_enabled: boolean;
        };
        ComputedFields: never;
        Insert: {
          invoice_template?: Json;
          base_currency?: string;
          created_at?: string;
          default_exchange_rate?: number;
          digest_enabled?: boolean;
          id?: string;
          join_code?: string;
          language?: string;
          name: string;
          onboarding_completed_at?: string | null;
          owner_id: string;
          plan?: string;
          plan_expires_at?: string;
          report_hour?: number;
          shop_type?: string | null;
          voice_enabled?: boolean;
        };
        Update: {
          invoice_template?: Json;
          base_currency?: string;
          created_at?: string;
          default_exchange_rate?: number;
          digest_enabled?: boolean;
          id?: string;
          join_code?: string;
          language?: string;
          name?: string;
          onboarding_completed_at?: string | null;
          owner_id?: string;
          plan?: string;
          plan_expires_at?: string;
          report_hour?: number;
          shop_type?: string | null;
          voice_enabled?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "shops_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "app_users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shops_plan_fkey";
            columns: ["plan"];
            isOneToOne: false;
            referencedRelation: "plans";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_invites: {
        Row: {
          created_by: string;
          expires_at: string;
          shop_id: string;
          token_hash: string;
          used_at: string | null;
          used_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_by: string;
          expires_at: string;
          shop_id: string;
          token_hash: string;
          used_at?: string | null;
          used_by?: string | null;
        };
        Update: {
          created_by?: string;
          expires_at?: string;
          shop_id?: string;
          token_hash?: string;
          used_at?: string | null;
          used_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "staff_invites_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "app_users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_invites_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_invites_used_by_fkey";
            columns: ["used_by"];
            isOneToOne: false;
            referencedRelation: "app_users";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_movements: {
        Row: {
          created_at: string;
          created_by: string | null;
          delta: number;
          id: number;
          item_id: string;
          reason: string;
          sale_id: string | null;
          shop_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          delta: number;
          id?: never;
          item_id: string;
          reason: string;
          sale_id?: string | null;
          shop_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          delta?: number;
          id?: never;
          item_id?: string;
          reason?: string;
          sale_id?: string | null;
          shop_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movements_shop_id_item_id_fkey";
            columns: ["shop_id", "item_id"];
            isOneToOne: false;
            referencedRelation: "items";
            referencedColumns: ["shop_id", "id"];
          },
          {
            foreignKeyName: "stock_movements_shop_id_sale_id_fkey";
            columns: ["shop_id", "sale_id"];
            isOneToOne: false;
            referencedRelation: "sales";
            referencedColumns: ["shop_id", "id"];
          },
        ];
      };
      action_dismissals: {
        Row: {
          dismissed_by: string | null;
          dismissed_until: string;
          kind: string;
          shop_id: string;
          subject_id: string;
        };
        ComputedFields: never;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      day_reviews: {
        Row: {
          business_date: string;
          confirmed_at: string;
          confirmed_by: string | null;
          no_missing_expenses: boolean;
          shop_id: string;
        };
        ComputedFields: never;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      expenses: {
        Row: {
          amount_minor: number;
          category: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          expense_date: string;
          id: string;
          note: string | null;
          shop_id: string;
          voided_at: string | null;
        };
        ComputedFields: never;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      item_cost_log: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: number;
          item_id: string;
          new_cost_minor: number | null;
          old_cost_minor: number | null;
          reason: string | null;
          sale_item_count: number | null;
          shop_id: string;
          source: string;
        };
        ComputedFields: never;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      stock_purchases: {
        Row: {
          created_at: string;
          created_by: string | null;
          currency: string;
          id: string;
          item_id: string;
          note: string | null;
          qty: number;
          shop_id: string;
          stock_after: number;
          total_cost_minor: number;
          unit_cost_after_minor: number | null;
        };
        ComputedFields: never;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      capture_imports: {
        Row: {
          id: string; shop_id: string; user_id: string; file_unique_id: string | null; photo_sha256: string; photo_path: string | null;
          status: string; extracted: Json | null; entry_count: number; review_count: number; model: string | null; usage: Json | null;
          error_code: string | null; attempts: number; result: Json | null; notified_at: string | null;
          created_at: string; updated_at: string; completed_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      voice_entries: {
        Row: {
          audio_ms: number | null;
          created_at: string;
          id: string;
          parsed: NonNullable<Json>;
          sale_id: string | null;
          shop_id: string;
          status: string;
          stt_provider: string;
          transcript: string;
          user_id: string;
          was_corrected: boolean;
        };
        ComputedFields: never;
        Insert: {
          audio_ms?: number | null;
          created_at?: string;
          id?: string;
          parsed: NonNullable<Json>;
          sale_id?: string | null;
          shop_id: string;
          status: string;
          stt_provider: string;
          transcript: string;
          user_id: string;
          was_corrected?: boolean;
        };
        Update: {
          audio_ms?: number | null;
          created_at?: string;
          id?: string;
          parsed?: NonNullable<Json>;
          sale_id?: string | null;
          shop_id?: string;
          status?: string;
          stt_provider?: string;
          transcript?: string;
          user_id?: string;
          was_corrected?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "voice_entries_sale_id_fkey";
            columns: ["sale_id"];
            isOneToOne: false;
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voice_entries_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "voice_entries_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "app_users";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      voice_accuracy: {
        Row: {
          accuracy: number | null;
          cancelled_entries: number | null;
          completed_entries: number | null;
          shop_id: string;
          total_entries: number | null;
          uncorrected_entries: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "voice_entries_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Functions: {
      get_shop_customization: { Args: { p_shop_id: string }; Returns: Json };
      update_shop_customization: { Args: { p_shop_id: string; p_patch: Json }; Returns: Json };
      set_item_metadata: { Args: { p_item_id: string; p_patch: Json }; Returns: Database['public']['Tables']['items']['Row'] };
      owner_document: { Args: { p_shop_id: string; p_kind: string; p_sale_id?: string; p_date?: string }; Returns: Json };
      accept_staff_invite: { Args: { p_token: string }; Returns: string };
      admin_audit_log: {
        Args: { p_limit?: number };
        Returns: {
          action: string;
          admin_id: string;
          created_at: string;
          detail: Json;
          id: number;
          shop_id: string;
        }[];
      };
      admin_set_voice_enabled: {
        Args: { p_enabled: boolean; p_shop_id: string };
        Returns: boolean;
      };
      admin_shops: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          khr_minor_30d: number;
          members: number;
          name: string;
          plan: string;
          sales_30d: number;
          shop_id: string;
          usd_minor_30d: number;
          voice_accuracy: number;
          voice_completed: number;
          voice_enabled: boolean;
          voice_total: number;
          voice_uncorrected: number;
        }[];
      };
      admin_voice_entries: {
        Args: { p_limit?: number; p_shop_id?: string };
        Returns: {
          audio_ms: number;
          created_at: string;
          id: string;
          shop_id: string;
          shop_name: string;
          status: string;
          stt_provider: string;
          transcript: string;
          unmatched: Json;
          was_corrected: boolean;
        }[];
      };
      assert_admin: { Args: Record<PropertyKey, never>; Returns: string };
      assert_consented: { Args: Record<PropertyKey, never>; Returns: string };
      assert_member: { Args: { p_shop_id: string }; Returns: string };
      assert_owner: { Args: { p_shop_id: string }; Returns: string };
      close_day: {
        Args: {
          p_counted_khr_minor: number;
          p_counted_usd_minor: number;
          p_date: string;
          p_note?: string;
          p_shop_id: string;
        };
        Returns: {
          business_date: string;
          closed_at: string;
          closed_by: string | null;
          counted_khr_minor: number;
          counted_usd_minor: number;
          diff_khr_minor: number | null;
          diff_usd_minor: number | null;
          expected_khr_minor: number;
          expected_usd_minor: number;
          id: string;
          note: string | null;
          shop_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "cash_closings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      complete_consent: {
        Args: {
          p_first_name: string;
          p_language_code: string;
          p_telegram_id: number;
          p_user_id?: string;
          p_username: string;
        };
        Returns: Json;
      };
      complete_onboarding: { Args: { p_shop_id: string }; Returns: Json };
      convert_minor: {
        Args: { p_amount: number; p_from: string; p_rate: number; p_to: string };
        Returns: number;
      };
      create_sale: {
        Args: {
          p_change_currency?: string;
          p_change_minor?: number;
          p_created_at?: string;
          p_currency: string;
          p_currency_paid?: string;
          p_discount_minor?: number;
          p_exchange_rate: number;
          p_id: string;
          p_lines: Json;
          p_note?: string;
          p_paid_minor?: number;
          p_payment_method: string;
          p_shop_id: string;
        };
        Returns: {
          business_date: string | null;
          change_currency: string | null;
          change_minor: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          currency_paid: string | null;
          exchange_rate: number;
          id: string;
          note: string | null;
          paid_minor: number | null;
          payment_method: string;
          refund_business_date: string | null;
          refund_reason: string | null;
          refund_restocked: boolean | null;
          refunded_at: string | null;
          shop_id: string;
          status: string;
          total_minor: number;
          void_reason: string | null;
          voided_at: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "sales";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_shop:
        | {
            Args: { p_currency: string; p_language: string; p_name: string; p_type: string };
            Returns: string;
          }
        | {
            Args: { p_exchange_rate?: number; p_name: string; p_user_id: string };
            Returns: {
              base_currency: string;
              created_at: string;
              default_exchange_rate: number;
              id: string;
              join_code: string;
              language: string;
              name: string;
              onboarding_completed_at: string | null;
              owner_id: string;
              plan: string;
              plan_expires_at: string;
              report_hour: number;
              shop_type: string | null;
              voice_enabled: boolean;
            };
            SetofOptions: {
              from: "*";
              to: "shops";
              isOneToOne: true;
              isSetofReturn: false;
            };
          };
      create_staff_invite: { Args: { p_shop_id: string }; Returns: Json };
      daily_summary: {
        Args: { p_date: string; p_shop_id: string };
        Returns: {
          cost_minor: number;
          currency: string;
          gross_minor: number;
          profit_minor: number;
          refunds_minor: number;
          sales_count: number;
        }[];
      };
      daily_top_items: {
        Args: { p_date: string; p_limit?: number; p_shop_id: string };
        Returns: {
          name: string;
          qty: number;
        }[];
      };
      effective_plan: { Args: { p_shop_id: string }; Returns: string };
      expected_cash: {
        Args: { p_date: string; p_shop_id: string };
        Returns: {
          currency: string;
          expected_minor: number;
        }[];
      };
      find_app_user: { Args: { p_telegram_id: number }; Returns: string };
      get_onboarding_progress: { Args: Record<PropertyKey, never>; Returns: Json };
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_shop_member: { Args: { p_shop_id: string }; Returns: boolean };
      join_shop: {
        Args: { p_join_code: string; p_user_id: string };
        Returns: {
          base_currency: string;
          created_at: string;
          default_exchange_rate: number;
          id: string;
          join_code: string;
          language: string;
          name: string;
          onboarding_completed_at: string | null;
          owner_id: string;
          plan: string;
          plan_expires_at: string;
          report_hour: number;
          shop_type: string | null;
          voice_enabled: boolean;
        };
        SetofOptions: {
          from: "*";
          to: "shops";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      log_anonymous_event: { Args: { p_name: string }; Returns: undefined };
      log_events: { Args: { p_events: Json }; Returns: number };
      low_stock_items: {
        Args: { p_limit?: number; p_shop_id: string };
        Returns: {
          item_id: string;
          low_stock_threshold: number;
          name: string;
          stock_qty: number;
        }[];
      };
      nightly_report_payload: { Args: { p_date?: string }; Returns: Json };
      refund_sale: {
        Args: { p_reason?: string; p_restock?: boolean; p_sale_id: string };
        Returns: {
          business_date: string | null;
          change_currency: string | null;
          change_minor: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          currency_paid: string | null;
          exchange_rate: number;
          id: string;
          note: string | null;
          paid_minor: number | null;
          payment_method: string;
          refund_business_date: string | null;
          refund_reason: string | null;
          refund_restocked: boolean | null;
          refunded_at: string | null;
          shop_id: string;
          status: string;
          total_minor: number;
          void_reason: string | null;
          voided_at: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "sales";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      restock_sale: { Args: { p_reason: string; p_sale_id: string }; Returns: undefined };
      save_onboarding_items: { Args: { p_items: Json; p_shop_id: string }; Returns: number };
      save_onboarding_progress: {
        Args: { p_data?: Json; p_flow?: string; p_step: string };
        Returns: undefined;
      };
      set_report_hour: { Args: { p_hour: number; p_shop_id: string }; Returns: undefined };
      staff_invite_preview: { Args: { p_token: string }; Returns: Json };
      telegram_login: {
        Args: {
          p_first_name: string;
          p_language_code: string;
          p_telegram_id: number;
          p_user_id?: string;
          p_username: string;
        };
        Returns: Json;
      };
      voice_cancel_entry: { Args: { p_entry_id: string }; Returns: string };
      voice_complete_entry: { Args: { p_entry_id: string; p_sale_id: string }; Returns: string };
      voice_context: { Args: { p_telegram_id: number }; Returns: Json };
      voice_create_draft: {
        Args: {
          p_audio_ms: number;
          p_parsed: Json;
          p_shop_id: string;
          p_stt_provider: string;
          p_transcript: string;
          p_user_id: string;
        };
        Returns: string;
      };
      voice_resolve_in_app: {
        Args: { p_corrected: boolean; p_entry_id: string; p_sale_id?: string };
        Returns: string;
      };
      capture_save: { Args: { p_entries: Json; p_import_id: string }; Returns: Json };
      capture_cancel: { Args: { p_import_id: string }; Returns: string };
      capture_notice: { Args: { p_import_id: string }; Returns: Json };
      add_expense: {
        Args: { p_amount_minor: number; p_category: string; p_currency: string; p_expense_date?: string; p_id: string; p_note?: string; p_shop_id: string };
        Returns: {
          amount_minor: number; category: string; created_at: string; created_by: string | null; currency: string;
          expense_date: string; id: string; note: string | null; shop_id: string; voided_at: string | null;
        };
      };
      adjust_stock: { Args: { p_item_id: string; p_new_qty: number }; Returns: Database['public']['Tables']['items']['Row'] };
      backfill_sale_costs: { Args: { p_cost_minor: number; p_item_id: string; p_sale_item_ids: string[] }; Returns: Json };
      confirm_day: {
        Args: { p_date: string; p_no_missing_expenses: boolean; p_shop_id: string };
        Returns: { business_date: string; confirmed_at: string; confirmed_by: string | null; no_missing_expenses: boolean; shop_id: string };
      };
      dismiss_action: { Args: { p_kind: string; p_shop_id: string; p_subject_id: string }; Returns: undefined };
      restock_item: { Args: { p_id: string; p_item_id: string; p_note?: string; p_qty: number; p_total_cost_minor: number }; Returns: Json };
      set_digest: { Args: { p_enabled: boolean; p_shop_id: string }; Returns: undefined };
      set_item_cost: { Args: { p_cost_minor: number | null; p_item_id: string; p_reason?: string }; Returns: Database['public']['Tables']['items']['Row'] };
      void_expense: { Args: { p_id: string }; Returns: {
          amount_minor: number; category: string; created_at: string; created_by: string | null; currency: string;
          expense_date: string; id: string; note: string | null; shop_id: string; voided_at: string | null;
        } };
      home_overview: { Args: { p_shop_id: string }; Returns: Json };
      list_sales: { Args: { p_before?: string; p_before_id?: string; p_from: string; p_limit?: number; p_shop_id: string; p_to: string }; Returns: Json };
      product_profit: {
        Args: { p_from: string; p_shop_id: string; p_to: string };
        Returns: { item_id: string | null; name: string; currency: string; qty: number; net_minor: number; known_cost_minor: number; contribution_minor: number; unknown_cost_lines: number; loss_lines: number; loss_minor: number }[];
      };
      profit_actions: { Args: { p_limit?: number; p_shop_id: string }; Returns: Json };
      profit_summary: { Args: { p_from: string; p_shop_id: string; p_to: string }; Returns: { currency: string; sales_count: number; net_sales_minor: number; refunds_minor: number; known_cost_minor: number; unknown_cost_net_minor: number; unknown_cost_lines: number; operating_expenses_minor: number; known_contribution_minor: number; profit_complete: boolean; gross_profit_minor: number | null; estimated_profit_minor: number | null }[] };
      set_sale_line_cost: { Args: { p_cost_minor: number; p_sale_item_ids: string[]; p_shop_id: string }; Returns: Json };
      shop_bootstrap: { Args: never; Returns: Json };
      void_sale: {
        Args: { p_reason?: string; p_sale_id: string };
        Returns: {
          business_date: string | null;
          change_currency: string | null;
          change_minor: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          currency_paid: string | null;
          exchange_rate: number;
          id: string;
          note: string | null;
          paid_minor: number | null;
          payment_method: string;
          refund_business_date: string | null;
          refund_reason: string | null;
          refund_restocked: boolean | null;
          refunded_at: string | null;
          shop_id: string;
          status: string;
          total_minor: number;
          void_reason: string | null;
          voided_at: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "sales";
          isOneToOne: true;
          isSetofReturn: false;
        };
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
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
