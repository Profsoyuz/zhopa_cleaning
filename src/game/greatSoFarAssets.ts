import type { GreatSoFarLayerId } from './layeredMusic';
import piano from '../../assets/music/Great So Far/OGG/Great So Far - Base 1 - Piano.ogg?url';
import glass from '../../assets/music/Great So Far/OGG/Great So Far - Base 2 - Glass Xylophone.ogg?url';
import baseChoir from '../../assets/music/Great So Far/OGG/Great So Far - Base 3 - Choir.ogg?url';
import leadGuitar from '../../assets/music/Great So Far/OGG/Great So Far - Lead 1 - Guitar.ogg?url';
import violin from '../../assets/music/Great So Far/OGG/Great So Far - Lead 2 - Violin.ogg?url';
import leadChoir from '../../assets/music/Great So Far/OGG/Great So Far - Lead 3 - Choir.ogg?url';
import supportGuitar from '../../assets/music/Great So Far/OGG/Great So Far - Supp. 1 - Guitar.ogg?url';
import whistle from '../../assets/music/Great So Far/OGG/Great So Far - Supp. 2 - Whistle Chords.ogg?url';
import chimes from '../../assets/music/Great So Far/OGG/Great So Far - Supp. 3 - Chimes.ogg?url';

/** Vite emits the existing source assets under the correct base URL in production. */
export const greatSoFarUrls: Record<GreatSoFarLayerId, string> = {
  piano, glass, 'base-choir': baseChoir, 'lead-guitar': leadGuitar, violin,
  'lead-choir': leadChoir, 'support-guitar': supportGuitar, whistle, chimes,
};
