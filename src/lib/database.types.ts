
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "alerts": {
                  Row: {
                    "attempts": number,"booking_id": string | null,"created_at": string,"dedupe_key": string,"dropped_at": string | null,"gym_id": string,"id": string,"kind": Database["public"]['Enums']["alert_kind"],"next_attempt_at": string,"sent_at": string | null,"waitlist_entry_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"booking_id"?: string | null,"created_at"?: string,"dedupe_key": string,"dropped_at"?: string | null,"gym_id": string,"id"?: string,"kind": Database["public"]['Enums']["alert_kind"],"next_attempt_at"?: string,"sent_at"?: string | null,"waitlist_entry_id"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"booking_id"?: string | null,"created_at"?: string,"dedupe_key"?: string,"dropped_at"?: string | null,"gym_id"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["alert_kind"],"next_attempt_at"?: string,"sent_at"?: string | null,"waitlist_entry_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "alerts_booking_id_gym_id_fkey"
      columns: ["booking_id","gym_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "alerts_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "alerts_waitlist_entry_id_gym_id_fkey"
      columns: ["waitlist_entry_id","gym_id"]
isOneToOne: false
      referencedRelation: "waitlist_entries"
      referencedColumns: ["id","gym_id"]
    }
                  ]
                },"bookings": {
                  Row: {
                    "attendance": Database["public"]['Enums']["attendance"] | null,"cancelled_at": string | null,"cancelled_late": boolean,"created_at": string,"credit_period_id": string | null,"entitlement_id": string | null,"gym_id": string,"id": string,"profile_id": string,"session_id": string,"status": Database["public"]['Enums']["booking_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "attendance"?: Database["public"]['Enums']["attendance"] | null,"cancelled_at"?: string | null,"cancelled_late"?: boolean,"created_at"?: string,"credit_period_id"?: string | null,"entitlement_id"?: string | null,"gym_id": string,"id"?: string,"profile_id": string,"session_id": string,"status"?: Database["public"]['Enums']["booking_status"]
                  }
                  Update: {
                    "attendance"?: Database["public"]['Enums']["attendance"] | null,"cancelled_at"?: string | null,"cancelled_late"?: boolean,"created_at"?: string,"credit_period_id"?: string | null,"entitlement_id"?: string | null,"gym_id"?: string,"id"?: string,"profile_id"?: string,"session_id"?: string,"status"?: Database["public"]['Enums']["booking_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_credit_period_id_gym_id_fkey"
      columns: ["credit_period_id","gym_id"]
isOneToOne: false
      referencedRelation: "credit_periods"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "bookings_entitlement_id_gym_id_fkey"
      columns: ["entitlement_id","gym_id"]
isOneToOne: false
      referencedRelation: "entitlements"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "bookings_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_profile_id_gym_id_fkey"
      columns: ["profile_id","gym_id"]
isOneToOne: false
      referencedRelation: "gym_profiles"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "bookings_session_id_gym_id_fkey"
      columns: ["session_id","gym_id"]
isOneToOne: false
      referencedRelation: "class_sessions"
      referencedColumns: ["id","gym_id"]
    }
                  ]
                },"calendar_tokens": {
                  Row: {
                    "created_at": string,"token": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"token": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"token"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"class_sessions": {
                  Row: {
                    "cancelled_at": string | null,"capacity": number,"class_type_id": string,"created_at": string,"duration_minutes": number,"edited": boolean,"gym_id": string,"id": string,"instructor_id": string | null,"starts_at": string,"template_date": string | null,"template_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"capacity": number,"class_type_id": string,"created_at"?: string,"duration_minutes": number,"edited"?: boolean,"gym_id": string,"id"?: string,"instructor_id"?: string | null,"starts_at": string,"template_date"?: string | null,"template_id"?: string | null
                  }
                  Update: {
                    "cancelled_at"?: string | null,"capacity"?: number,"class_type_id"?: string,"created_at"?: string,"duration_minutes"?: number,"edited"?: boolean,"gym_id"?: string,"id"?: string,"instructor_id"?: string | null,"starts_at"?: string,"template_date"?: string | null,"template_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "class_sessions_class_type_id_gym_id_fkey"
      columns: ["class_type_id","gym_id"]
isOneToOne: false
      referencedRelation: "class_types"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "class_sessions_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "class_sessions_instructor_id_gym_id_fkey"
      columns: ["instructor_id","gym_id"]
isOneToOne: false
      referencedRelation: "gym_profiles"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "class_sessions_template_id_gym_id_fkey"
      columns: ["template_id","gym_id"]
isOneToOne: false
      referencedRelation: "class_templates"
      referencedColumns: ["id","gym_id"]
    }
                  ]
                },"class_templates": {
                  Row: {
                    "capacity": number,"class_type_id": string,"created_at": string,"duration_minutes": number,"gym_id": string,"id": string,"instructor_id": string | null,"start_time": string,"starts_on": string,"stopped_at": string | null,"weekdays": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity": number,"class_type_id": string,"created_at"?: string,"duration_minutes": number,"gym_id": string,"id"?: string,"instructor_id"?: string | null,"start_time": string,"starts_on": string,"stopped_at"?: string | null,"weekdays": (number)[]
                  }
                  Update: {
                    "capacity"?: number,"class_type_id"?: string,"created_at"?: string,"duration_minutes"?: number,"gym_id"?: string,"id"?: string,"instructor_id"?: string | null,"start_time"?: string,"starts_on"?: string,"stopped_at"?: string | null,"weekdays"?: (number)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "class_templates_class_type_id_gym_id_fkey"
      columns: ["class_type_id","gym_id"]
isOneToOne: false
      referencedRelation: "class_types"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "class_templates_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "class_templates_instructor_id_gym_id_fkey"
      columns: ["instructor_id","gym_id"]
isOneToOne: false
      referencedRelation: "gym_profiles"
      referencedColumns: ["id","gym_id"]
    }
                  ]
                },"class_types": {
                  Row: {
                    "created_at": string,"gym_id": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"gym_id": string,"id"?: string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"gym_id"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "class_types_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_entries": {
                  Row: {
                    "amount": number,"booking_id": string | null,"created_at": string,"gym_id": string,"id": string,"period_id": string,"reason": Database["public"]['Enums']["credit_reason"]
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"booking_id"?: string | null,"created_at"?: string,"gym_id": string,"id"?: string,"period_id": string,"reason": Database["public"]['Enums']["credit_reason"]
                  }
                  Update: {
                    "amount"?: number,"booking_id"?: string | null,"created_at"?: string,"gym_id"?: string,"id"?: string,"period_id"?: string,"reason"?: Database["public"]['Enums']["credit_reason"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_entries_booking_id_gym_id_fkey"
      columns: ["booking_id","gym_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "credit_entries_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_entries_period_id_gym_id_fkey"
      columns: ["period_id","gym_id"]
isOneToOne: false
      referencedRelation: "credit_periods"
      referencedColumns: ["id","gym_id"]
    }
                  ]
                },"credit_periods": {
                  Row: {
                    "balance": number,"created_at": string,"ends_on": string,"entitlement_id": string,"gym_id": string,"id": string,"starts_on": string
                  }
                  ComputedFields: never
                  Insert: {
                    "balance"?: number,"created_at"?: string,"ends_on": string,"entitlement_id": string,"gym_id": string,"id"?: string,"starts_on": string
                  }
                  Update: {
                    "balance"?: number,"created_at"?: string,"ends_on"?: string,"entitlement_id"?: string,"gym_id"?: string,"id"?: string,"starts_on"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_periods_entitlement_id_gym_id_fkey"
      columns: ["entitlement_id","gym_id"]
isOneToOne: false
      referencedRelation: "entitlements"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "credit_periods_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    }
                  ]
                },"entitlements": {
                  Row: {
                    "created_at": string,"ended_at": string | null,"ends_on": string | null,"gym_id": string,"id": string,"product_id": string,"profile_id": string,"starts_on": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ended_at"?: string | null,"ends_on"?: string | null,"gym_id": string,"id"?: string,"product_id": string,"profile_id": string,"starts_on": string
                  }
                  Update: {
                    "created_at"?: string,"ended_at"?: string | null,"ends_on"?: string | null,"gym_id"?: string,"id"?: string,"product_id"?: string,"profile_id"?: string,"starts_on"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entitlements_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entitlements_product_id_gym_id_fkey"
      columns: ["product_id","gym_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "entitlements_profile_id_gym_id_fkey"
      columns: ["profile_id","gym_id"]
isOneToOne: false
      referencedRelation: "gym_profiles"
      referencedColumns: ["id","gym_id"]
    }
                  ]
                },"gym_profiles": {
                  Row: {
                    "created_at": string,"gym_id": string,"id": string,"name": string,"role": Database["public"]['Enums']["gym_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"gym_id": string,"id"?: string,"name": string,"role"?: Database["public"]['Enums']["gym_role"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"gym_id"?: string,"id"?: string,"name"?: string,"role"?: Database["public"]['Enums']["gym_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "gym_profiles_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    }
                  ]
                },"gyms": {
                  Row: {
                    "cancellation_hours": number,"created_at": string,"id": string,"name": string,"slug": string,"time_zone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancellation_hours"?: number,"created_at"?: string,"id"?: string,"name": string,"slug": string,"time_zone": string
                  }
                  Update: {
                    "cancellation_hours"?: number,"created_at"?: string,"id"?: string,"name"?: string,"slug"?: string,"time_zone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"invites": {
                  Row: {
                    "accepted_at": string | null,"created_at": string,"email": string,"expires_at": string,"gym_id": string,"id": string,"role": Database["public"]['Enums']["gym_role"],"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"gym_id": string,"id"?: string,"role": Database["public"]['Enums']["gym_role"],"token_hash": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"gym_id"?: string,"id"?: string,"role"?: Database["public"]['Enums']["gym_role"],"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invites_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_owners": {
                  Row: {
                    "user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "user_id": string
                  }
                  Update: {
                    "user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"product_class_types": {
                  Row: {
                    "class_type_id": string,"created_at": string,"gym_id": string,"product_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "class_type_id": string,"created_at"?: string,"gym_id": string,"product_id": string
                  }
                  Update: {
                    "class_type_id"?: string,"created_at"?: string,"gym_id"?: string,"product_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_class_types_class_type_id_gym_id_fkey"
      columns: ["class_type_id","gym_id"]
isOneToOne: false
      referencedRelation: "class_types"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "product_class_types_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_class_types_product_id_gym_id_fkey"
      columns: ["product_id","gym_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id","gym_id"]
    }
                  ]
                },"products": {
                  Row: {
                    "archived_at": string | null,"classes": number | null,"created_at": string,"gym_id": string,"id": string,"kind": Database["public"]['Enums']["product_kind"],"name": string,"period": Database["public"]['Enums']["allowance_period"] | null,"valid_days": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"classes"?: number | null,"created_at"?: string,"gym_id": string,"id"?: string,"kind": Database["public"]['Enums']["product_kind"],"name": string,"period"?: Database["public"]['Enums']["allowance_period"] | null,"valid_days"?: number | null
                  }
                  Update: {
                    "archived_at"?: string | null,"classes"?: number | null,"created_at"?: string,"gym_id"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["product_kind"],"name"?: string,"period"?: Database["public"]['Enums']["allowance_period"] | null,"valid_days"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    }
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"id": string,"p256dh": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"id"?: string,"p256dh": string,"user_id": string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"id"?: string,"p256dh"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"waitlist_entries": {
                  Row: {
                    "created_at": string,"gym_id": string,"id": string,"profile_id": string,"session_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"gym_id": string,"id"?: string,"profile_id": string,"session_id": string
                  }
                  Update: {
                    "created_at"?: string,"gym_id"?: string,"id"?: string,"profile_id"?: string,"session_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "waitlist_entries_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waitlist_entries_profile_id_gym_id_fkey"
      columns: ["profile_id","gym_id"]
isOneToOne: false
      referencedRelation: "gym_profiles"
      referencedColumns: ["id","gym_id"]
    },{
      foreignKeyName: "waitlist_entries_session_id_gym_id_fkey"
      columns: ["session_id","gym_id"]
isOneToOne: false
      referencedRelation: "class_sessions"
      referencedColumns: ["id","gym_id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invite":
{ Args: { "name": string,"token": string }; Returns: string
                           },
"adjust_credits":
{ Args: { "amount": number,"entitlement_id": string }; Returns: undefined
                           },
"archive_product":
{ Args: { "product_id": string }; Returns: undefined
                           },
"assign_product":
{ Args: { "ends_on": string,"product_id": string,"profile_id": string,"starts_on": string }; Returns: string
                           },
"book_session":
{ Args: { "session_id": string }; Returns: string
                           },
"calendar_feed":
{ Args: { "token": string }; Returns: Json
                           },
"cancel_booking":
{ Args: { "accept_late"?: boolean,"booking_id": string }; Returns: undefined
                           },
"cancel_session":
{ Args: { "confirmed": boolean,"session_id": string }; Returns: undefined
                           },
"claim_alerts":
{ Args: { "max_alerts"?: number }; Returns: {
              "alert_ids": (string)[],"classes": Json,"email": string,"gym_name": string,"gym_slug": string,"kind": Database["public"]['Enums']["alert_kind"],"locale": string,"subscriptions": Json,"time_zone": string
            }[]
                           },
"create_calendar_token":
{ Args: { "replace"?: boolean }; Returns: string
                           },
"create_gym":
{ Args: { "name": string,"slug": string,"time_zone": string }; Returns: string
                           },
"create_invite":
{ Args: { "email": string,"gym_id": string,"role": Database["public"]['Enums']["gym_role"] }; Returns: string
                           },
"create_product":
{ Args: { "class_type_ids": (string)[],"classes": number,"gym_id": string,"kind": Database["public"]['Enums']["product_kind"],"name": string,"period": Database["public"]['Enums']["allowance_period"],"valid_days": number }; Returns: string
                           },
"create_session":
{ Args: { "capacity": number,"class_type": string,"duration_minutes": number,"gym_id": string,"instructor_id": string,"starts_at": string }; Returns: string
                           },
"create_template":
{ Args: { "capacity": number,"class_type": string,"duration_minutes": number,"gym_id": string,"instructor_id": string,"start_time": string,"starts_on": string,"weekdays": (number)[] }; Returns: string
                           },
"delete_push_subscription":
{ Args: { "endpoint": string }; Returns: undefined
                           },
"end_entitlement":
{ Args: { "entitlement_id": string }; Returns: undefined
                           },
"finish_alerts":
{ Args: { "alert_ids": (string)[],"delivered": boolean }; Returns: undefined
                           },
"get_gym_page":
{ Args: { "slug": string }; Returns: {
              "name": string
            }[]
                           },
"get_invite":
{ Args: { "token": string }; Returns: {
              "gym_name": string,"gym_slug": string,"role": Database["public"]['Enums']["gym_role"]
            }[]
                           },
"health_check":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"join_gym":
{ Args: { "name": string,"slug": string }; Returns: undefined
                           },
"join_waitlist":
{ Args: { "session_id": string }; Returns: undefined
                           },
"leave_waitlist":
{ Args: { "session_id": string }; Returns: undefined
                           },
"list_attendance":
{ Args: { "from_date": string,"gym_id": string,"to_date": string }; Returns: {
              "cancelled": boolean,"capacity": number,"class_type": string,"duration_minutes": number,"editable": boolean,"id": string,"instructor": string,"people": Json,"started": boolean,"starts_at": string
            }[]
                           },
"list_entitlements":
{ Args: { "profile_id": string }; Returns: {
              "class_types": (string)[],"classes": number,"ends_on": string,"id": string,"kind": Database["public"]['Enums']["product_kind"],"name": string,"period": Database["public"]['Enums']["allowance_period"],"period_ends_on": string,"remaining": number,"starts_on": string
            }[]
                           },
"list_sessions":
{ Args: { "from_date": string,"gym_id": string,"to_date": string }; Returns: {
              "booked": number,"cancel_by": string,"cancelled": boolean,"capacity": number,"class_type": string,"duration_minutes": number,"id": string,"instructor": string,"instructor_id": string,"my_booking_id": string,"my_booking_used_credit": boolean,"on_waitlist": boolean,"starts_at": string,"weekly": boolean
            }[]
                           },
"remove_push_subscription":
{ Args: { "endpoint": string }; Returns: undefined
                           },
"save_push_subscription":
{ Args: { "auth": string,"endpoint": string,"p256dh": string }; Returns: undefined
                           },
"set_attendance":
{ Args: { "attendance": Database["public"]['Enums']["attendance"],"booking_id": string }; Returns: undefined
                           },
"set_cancellation_hours":
{ Args: { "gym_id": string,"hours": number }; Returns: undefined
                           },
"stop_template":
{ Args: { "confirmed": boolean,"template_id": string }; Returns: undefined
                           },
"update_session":
{ Args: { "capacity": number,"class_type": string,"duration_minutes": number,"instructor_id": string,"session_id": string,"starts_at": string }; Returns: undefined
                           },
"update_template":
{ Args: { "capacity": number,"class_type": string,"confirmed": boolean,"duration_minutes": number,"instructor_id": string,"start_time": string,"template_id": string,"weekdays": (number)[] }; Returns: undefined
                           }
          }
          Enums: {
            "alert_kind": "booked"|"changed"|"cancelled"|"reminder"|"spot","allowance_period": "week"|"month","attendance": "attended"|"no_show","booking_status": "confirmed"|"cancelled","credit_reason": "added"|"used"|"returned"|"expired"|"adjusted","gym_role": "member"|"instructor"|"admin","product_kind": "unlimited"|"limited"|"pack"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "alert_kind": ["booked", "changed", "cancelled", "reminder", "spot"],"allowance_period": ["week", "month"],"attendance": ["attended", "no_show"],"booking_status": ["confirmed", "cancelled"],"credit_reason": ["added", "used", "returned", "expired", "adjusted"],"gym_role": ["member", "instructor", "admin"],"product_kind": ["unlimited", "limited", "pack"]
          }
        }
} as const
