// Rig constructors registry for composing custom species blueprints.
import { spineRig } from './spine.ts';
import { wingedRig } from './winged.ts';
import { flukeRig } from './fluke.ts';

export const rigs = {
  spine: spineRig,
  winged: wingedRig,
  fluke: flukeRig,
} as const;

export type { SpineRigOptions, FinSpec, TailSpec, DorsalSpec } from './spine';
export type { WingedRigOptions } from './winged';
export type { FlukeRigOptions } from './fluke';
