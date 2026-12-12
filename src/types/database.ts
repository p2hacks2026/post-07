export type ProfileRow = {
  id: string;
  name: string;
  icon_url: string | null;
  icon_path?: string | null;
  created_at: string;
};

export type GroupRow = {
  id: string;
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

export type GroupMemberWithProfile = GroupMemberRow & {
  profiles: Pick<ProfileRow, "id" | "name" | "icon_url"> | null;
};

export type GroupWithRole = GroupRow & {
  role: GroupMemberRole;
};

export type GroupInviteRow = {
  id: string;
  group_id: string;
  token: string;
  created_by: string;
  expires_at: string;
  max_uses: number | null;
  use_count: number;
  revoked_at: string | null;
  created_at: string;
};

export type GroupInvitePreviewMember = {
  id: string;
  name: string;
  icon_url: string | null;
};

export type GroupInvitePreview = {
  group_name: string;
  expires_at: string;
  remaining_uses: number | null;
  member_count?: number;
  members?: GroupInvitePreviewMember[];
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
  topic: string | null;
  tags: string[];
  created_at: string;
};

export type PinGroupRow = {
  pin_id: string;
  group_id: string;
  created_at: string;
};

export type PinCommentRow = {
  id: string;
  pin_id: string;
  user_id: string;
  body: string;
  created_at: string;
  updated_at: string;
};

export type PinCommentWithProfile = PinCommentRow & {
  profiles: Pick<ProfileRow, "id" | "name" | "icon_url"> | null;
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
          name: string;
          created_by: string;
          created_at?: string;
        };
        Update: {
          id?: string;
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
      group_invites: {
        Row: GroupInviteRow;
        Insert: {
          id?: string;
          group_id: string;
          token: string;
          created_by: string;
          expires_at: string;
          max_uses?: number | null;
          use_count?: number;
          revoked_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          token?: string;
          created_by?: string;
          expires_at?: string;
          max_uses?: number | null;
          use_count?: number;
          revoked_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "group_invites_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_invites_created_by_fkey";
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
          topic?: string | null;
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
          topic?: string | null;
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
      pin_comments: {
        Row: PinCommentRow;
        Insert: {
          id?: string;
          pin_id: string;
          user_id: string;
          body: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          pin_id?: string;
          user_id?: string;
          body?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pin_comments_pin_id_fkey";
            columns: ["pin_id"];
            isOneToOne: false;
            referencedRelation: "pins";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pin_comments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      update_profile: {
        Args: {
          p_name: string;
          p_icon_url?: string | null;
        };
        Returns: ProfileRow;
      };
      create_group: {
        Args: { p_name: string };
        Returns: GroupRow;
      };
      rename_group: {
        Args: { p_group_id: string; p_name: string };
        Returns: GroupRow;
      };
      create_group_invite: {
        Args: {
          p_group_id: string;
        };
        Returns: GroupInviteRow;
      };
      revoke_group_invite: {
        Args: { p_invite_id: string };
        Returns: undefined;
      };
      get_group_invite_preview: {
        Args: { p_token: string };
        Returns: GroupInvitePreview[];
      };
      join_group_by_invite: {
        Args: { p_token: string };
        Returns: GroupRow;
      };
      remove_group_member: {
        Args: {
          p_group_id: string;
          p_target_user_id: string;
        };
        Returns: undefined;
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
          p_topic?: string | null;
        };
        Returns: PinRow;
      };
      update_pin_caption: {
        Args: {
          p_pin_id: string;
          p_caption: string | null;
        };
        Returns: PinRow;
      };
      upsert_pin_comment: {
        Args: {
          p_pin_id: string;
          p_body: string;
        };
        Returns: PinCommentRow;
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
