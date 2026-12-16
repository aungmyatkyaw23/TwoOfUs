export type Player = "him" | "her";

export type BingoState = {
  initialized: boolean;
  numbers: number[];
  marks: Record<Player, number[]>;
  turn: Player;
  status: "playing" | "won" | "draw";
  winner: Player | null;
  scores: Record<Player, number>;
};
export type BucketCategory = "Dates" | "Travel" | "Food" | "Cozy nights";

export type BucketItem = {
  id: string;
  title: string;
  category: BucketCategory;
  target_date: string | null;
  note: string | null;
  is_done: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type Point = { x: number; y: number };

export type Stroke = {
  id: string;
  color: string;
  size: number;
  points: Point[];
};

export type DoodleRow = {
  id: boolean;
  strokes: Stroke[];
  updated_at: string;
};

export type GameState = {
  id: boolean;
  board: ("X" | "O" | null)[];
  turn: Player;
  status: "playing" | "won" | "draw";
  winner: Player | null;
  score: { him: number; her: number; ties: number };
  updated_at: string;
};

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      pair_doodle: {
        Row: { id: boolean; strokes: Json; updated_by: string | null; updated_at: string };
        Insert: { id?: boolean; strokes?: Json; updated_by?: string | null; updated_at?: string };
        Update: { strokes?: Json; updated_by?: string | null; updated_at?: string };
        Relationships: [];
      };
      pair_game: {
        Row: { id: boolean; board: Json; turn: string; status: string; winner: string | null; score: Json; updated_at: string };
        Insert: { id?: boolean; board?: Json; turn?: string; status?: string; winner?: string | null; score?: Json; updated_at?: string };
        Update: { board?: Json; turn?: string; status?: string; winner?: string | null; score?: Json; updated_at?: string };
        Relationships: [];
      };
      pair_bingo: {
        Row: { id: boolean; state: Json; updated_at: string };
        Insert: { id?: boolean; state?: Json; updated_at?: string };
        Update: { state?: Json; updated_at?: string };
        Relationships: [];
      };
      pair_archery: {
        Row: { id: boolean; state: Json; turn: string; revision: number; updated_at: string };
        Insert: { id?: boolean; state?: Json; turn?: string; revision?: number; updated_at?: string };
        Update: { state?: Json; turn?: string; revision?: number; updated_at?: string };
        Relationships: [];
      };
      shared_bucket_items: {
        Row: BucketItem;
        Insert: { id?: string; title: string; category?: BucketCategory; target_date?: string | null; note?: string | null; is_done?: boolean; created_by?: string; created_at?: string; updated_at?: string };
        Update: { title?: string; category?: BucketCategory; target_date?: string | null; note?: string | null; is_done?: boolean; updated_at?: string };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      get_my_player: { Args: Record<string, never>; Returns: string };
      ensure_pair_doodle: { Args: Record<string, never>; Returns: Json };
      append_doodle_stroke: { Args: { p_stroke: Json }; Returns: Json };
      save_doodle_snapshot: { Args: { p_strokes: Json }; Returns: Json };
      ensure_pair_game: { Args: Record<string, never>; Returns: Json };
      make_tic_tac_toe_move: { Args: { p_cell_index: number }; Returns: Json };
      reset_tic_tac_toe: { Args: Record<string, never>; Returns: Json };
      ensure_pair_bingo: { Args: Record<string, never>; Returns: Json };
      make_pair_bingo_pick: { Args: { p_cell_index: number }; Returns: Json };
      reset_pair_bingo: { Args: Record<string, never>; Returns: Json };
      ensure_pair_archery: { Args: Record<string, never>; Returns: Json };
      initialize_pair_archery: { Args: { p_state: Json }; Returns: Json };
      save_pair_archery_turn: { Args: { p_actor: string; p_expected_revision: number; p_state: Json }; Returns: Json };
      reset_pair_archery: { Args: { p_state: Json }; Returns: Json };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
