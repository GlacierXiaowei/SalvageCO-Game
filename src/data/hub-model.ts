import { shellChunks } from './lobby/shell.ts';
import { treasureChunks } from './lobby/treasure-potential.ts';
import { equipChunks } from './lobby/equip-contract.ts';

/** Models live in local coordinates. Repeated frames, windows and rails share a mesh. */
export const HUB_CHUNKS = [...shellChunks, ...treasureChunks, ...equipChunks];
export const HUB_ASSETS = [...new Map(HUB_CHUNKS.map(chunk => [chunk.id, chunk])).values()];
