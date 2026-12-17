import type { Action, Slot, Sq } from '../../engine/index.ts';

/** 遊び方の案内（普通の対局では使わない） */
export interface Coach {
  step: number;
  total: number;
  title: string;
  text: string;
  /** 示すマス・自分の札・相手の札 */
  spot?: readonly Sq[];
  slot?: Slot;
  foeHand?: boolean;
  /** この手だけ選べる */
  allow(a: Action): boolean;
  /** できたので、次へ進む */
  next: { label: string; go(): void } | null;
  quit(): void;
}
