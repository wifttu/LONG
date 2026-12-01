// Emotes: the character acts them out (everyone nearby sees it). One-off
// emotes play for `dur` seconds; looping ones (dance, sit) go on until the
// player moves or does something else.

export interface EmoteDef {
  id: string;
  name: string;
  /** seconds a one-off emote plays */
  dur: number;
  loop?: boolean;
  /** rare: sold in the store (outside the game); the face changes too */
  rare?: boolean;
  /** the body motion it uses (default: its own id) */
  pose?: string;
  /** the face it puts on (rare emotes) */
  face?: 'hearts' | 'cry' | 'laugh' | 'rage';
  /** store price in gems */
  price?: number;
}

export const EMOTES: EmoteDef[] = [
  { id: 'wave', name: '손 흔들기', dur: 2.4 },
  { id: 'bow', name: '꾸벅 인사', dur: 1.8 },
  { id: 'dance', name: '춤추기', dur: 0, loop: true },
  { id: 'sit', name: '앉기', dur: 0, loop: true },
  { id: 'cheer', name: '만세', dur: 2.4 },
  { id: 'heart', name: '하트', dur: 2.4 },
  { id: 'angry', name: '화내기', dur: 2.2 },
  { id: 'laugh', name: '웃기', dur: 2.4 },
  // rare: the face changes with the motion
  { id: 'r_heart', name: '하트 눈 포옥', dur: 3.2, rare: true, pose: 'heart', face: 'hearts', price: 300 },
  { id: 'r_cry', name: '엉엉 울기', dur: 3.2, rare: true, pose: 'cry', face: 'cry', price: 300 },
  { id: 'r_laugh', name: '폭소 눈웃음', dur: 3.2, rare: true, pose: 'bellylaugh', face: 'laugh', price: 300 },
  { id: 'r_rage', name: '얼굴 빨개지는 분노', dur: 3.2, rare: true, pose: 'angry', face: 'rage', price: 300 },
];

export const EMOTE_BY_ID: Record<string, EmoteDef> = Object.fromEntries(EMOTES.map((e) => [e.id, e]));

/** How long a looping emote may run before it stops on its own (seconds). */
export const EMOTE_LOOP_MAX = 600;
