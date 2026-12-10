export type ProfileRow = {
  id: string;
  name: string;
  icon_url: string | null;
  created_at: string;
};

export type GroupRow = {
  id: string;
  code: string;
  name: string;
  created_by: string;
  created_at: string;
};

export type GroupMemberRole = "owner" | "member";

export type GroupMemberRow = {
  group_id: string;
  user_id: string;
  role: GroupMemberRole;
  joined_at: string;
};

export type GroupWithRole = GroupRow & {
  role: GroupMemberRole;
};

export type GroupPreview = {
  id: string;
  code: string;
  name: string;
  member_count: number;
};

export type MapScope =
  | { type: "public" }
  | { type: "mine" }
  | { type: "group"; groupId: string };

export type PinRow = {
  id: string;
  user_id: string;
  group_id: string | null;
  is_public: boolean;
  image_url: string;
  thumbnail_url: string | null;
  latitude: number;
  longitude: number;
  caption: string | null;
  tags: string[];
  created_at: string;
};

export type PinGroupRow = {
  pin_id: string;
  group_id: string;
  created_at: string;
};

export type PinWithProfile = PinRow & {
  profiles: Pick<ProfileRow, "id" | "name" | "icon_url"> | null;
  group_ids: string[];
  image_path?: string | null;
  thumbnail_path?: string | null;
};

export type ClusterNodeItem = {
  clusterId: string;
  isCluster: boolean;
  longitude: number;
  latitude: number;
  pins: PinWithProfile[];
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: {
          id: string;
          name: string;
          icon_url?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          icon_url?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      groups: {
        Row: GroupRow;
        Insert: {
          id?: string;
          code: string;
          name: string;
          created_by: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          name?: string;
          created_by?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "groups_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      group_members: {
        Row: GroupMemberRow;
        Insert: {
          group_id: string;
          user_id: string;
          role?: GroupMemberRole;
          joined_at?: string;
        };
        Update: {
          group_id?: string;
          user_id?: string;
          role?: GroupMemberRole;
          joined_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pins: {
        Row: PinRow;
        Insert: {
          id?: string;
          user_id: string;
          group_id?: string | null;
          is_public?: boolean;
          image_url: string;
          thumbnail_url?: string | null;
          latitude: number;
          longitude: number;
          caption?: string | null;
          tags?: string[];
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          group_id?: string | null;
          is_public?: boolean;
          image_url?: string;
          thumbnail_url?: string | null;
          latitude?: number;
          longitude?: number;
          caption?: string | null;
          tags?: string[];
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pins_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pins_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
      pin_groups: {
        Row: PinGroupRow;
        Insert: {
          pin_id: string;
          group_id: string;
          created_at?: string;
        };
        Update: {
          pin_id?: string;
          group_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pin_groups_pin_id_fkey";
            columns: ["pin_id"];
            isOneToOne: false;
            referencedRelation: "pins";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pin_groups_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      create_group: {
        Args: { p_name: string };
        Returns: GroupRow;
      };
      join_group_by_code: {
        Args: { p_code: string };
        Returns: GroupRow;
      };
      get_group_preview_by_code: {
        Args: { p_code: string };
        Returns: GroupPreview[];
      };
      create_pin: {
        Args: {
          p_image_url: string;
          p_thumbnail_url: string | null;
          p_latitude: number;
          p_longitude: number;
          p_caption?: string | null;
          p_tags?: string[];
          p_is_public?: boolean;
          p_group_ids?: string[];
        };
        Returns: PinRow;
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
