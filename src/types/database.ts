export type ProfileRow = {
  id: string;
  name: string;
  icon_url: string | null;
  created_at: string;
};

export type PinRow = {
  id: string;
  user_id: string;
  image_url: string;
  thumbnail_url: string | null;
  latitude: number;
  longitude: number;
  caption: string | null;
  tags: string[];
  created_at: string;
};

export type PinWithProfile = PinRow & {
  profiles: Pick<ProfileRow, "id" | "name" | "icon_url"> | null;
};

export type PinLikeRow = {
  id: string;
  pin_id: string;
  user_id: string;
  created_at: string;
};

export type PinCommentRow = {
  id: string;
  pin_id: string;
  user_id: string;
  body: string;
  created_at: string;
};

export type PinCommentWithProfile = PinCommentRow & {
  profiles: Pick<ProfileRow, "id" | "name" | "icon_url"> | null;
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
      pins: {
        Row: PinRow;
        Insert: {
          id?: string;
          user_id: string;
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
        ];
      };
      pin_likes: {
        Row: PinLikeRow;
        Insert: {
          id?: string;
          pin_id: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          pin_id?: string;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pin_likes_pin_id_fkey";
            columns: ["pin_id"];
            isOneToOne: false;
            referencedRelation: "pins";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pin_likes_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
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
        };
        Update: {
          id?: string;
          pin_id?: string;
          user_id?: string;
          body?: string;
          created_at?: string;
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
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

