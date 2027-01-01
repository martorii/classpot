
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "bookings": {
                  Row: {
                    "cancelled_at": string | null,"created_at": string,"gym_id": string,"id": string,"profile_id": string,"session_id": string,"status": Database["public"]['Enums']["booking_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"created_at"?: string,"gym_id": string,"id"?: string,"profile_id": string,"session_id": string,"status"?: Database["public"]['Enums']["booking_status"]
                  }
                  Update: {
                    "cancelled_at"?: string | null,"created_at"?: string,"gym_id"?: string,"id"?: string,"profile_id"?: string,"session_id"?: string,"status"?: Database["public"]['Enums']["booking_status"]
                  }
                  Relationships: [
                    {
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
                },"class_sessions": {
                  Row: {
                    "capacity": number,"created_at": string,"duration_minutes": number,"gym_id": string,"id": string,"starts_at": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity": number,"created_at"?: string,"duration_minutes": number,"gym_id": string,"id"?: string,"starts_at": string,"title": string
                  }
                  Update: {
                    "capacity"?: number,"created_at"?: string,"duration_minutes"?: number,"gym_id"?: string,"id"?: string,"starts_at"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "class_sessions_gym_id_fkey"
      columns: ["gym_id"]
isOneToOne: false
      referencedRelation: "gyms"
      referencedColumns: ["id"]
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
                    "created_at": string,"id": string,"name": string,"slug": string,"time_zone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"slug": string,"time_zone": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"slug"?: string,"time_zone"?: string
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
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invite":
{ Args: { "name": string,"token": string }; Returns: string
                           },
"book_session":
{ Args: { "session_id": string }; Returns: string
                           },
"cancel_booking":
{ Args: { "booking_id": string }; Returns: undefined
                           },
"create_gym":
{ Args: { "name": string,"slug": string,"time_zone": string }; Returns: string
                           },
"create_invite":
{ Args: { "email": string,"gym_id": string,"role": Database["public"]['Enums']["gym_role"] }; Returns: string
                           },
"create_session":
{ Args: { "capacity": number,"duration_minutes": number,"gym_id": string,"starts_at": string,"title": string }; Returns: string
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
"list_sessions":
{ Args: { "gym_id": string }; Returns: {
              "booked": number,"capacity": number,"duration_minutes": number,"id": string,"my_booking_id": string,"starts_at": string,"title": string
            }[]
                           },
"set_session_capacity":
{ Args: { "capacity": number,"session_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "booking_status": "confirmed"|"cancelled","gym_role": "member"|"instructor"|"admin"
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
            "booking_status": ["confirmed", "cancelled"],"gym_role": ["member", "instructor", "admin"]
          }
        }
} as const
