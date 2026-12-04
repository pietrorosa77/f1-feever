import { atlasUrl, officialUrl, type Event } from '../game/calendar';
import { h } from './dom';

/** Two small links under a circuit: its page on formula1.com and its page in the circuit atlas, for the photographs and the history. */
export function circuitLinks(event: Event): HTMLElement {
  const link = (href: string, label: string): HTMLElement => h('a', { class: 'mini-link', href, target: '_blank', rel: 'noopener noreferrer' }, label);
  return h('div', { class: 'race-links' }, link(officialUrl(event), 'GRAND PRIX PAGE ↗'), link(atlasUrl(event), 'CIRCUIT GUIDE ↗'));
}
