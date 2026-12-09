import { AUDIO_ENGINE_RESOURCE_KEY, type AudioBackend } from '@forgeax/engine/audio';
import type { World } from '@forgeax/engine/ecs';
import type { AudioSettings } from '../data/sounds.ts';

export function setAudioVolume(world: World, audio: AudioSettings): void {
  const backend = world.getResource<AudioBackend>(AUDIO_ENGINE_RESOURCE_KEY);
  backend.setBusVolume('music', audio.music);
  backend.setBusVolume('sfx', audio.sfx);
}
