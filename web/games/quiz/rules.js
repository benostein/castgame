// How Quiz Night goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { beside, person, row } from '../../shared/example.js';

export const rules = () => ['Everyone answers at once, on their own phone.', 'The closer or quicker you are, the more you score.'];

export const example = (people) => beside(h('img.qz-example', { src: new URL('./flags/no.svg', import.meta.url).href, alt: '' }),
  h('b', 'Whose flag is this?'),
  row('Iceland', person(people[0]), 'off'),
  row('Norway', person(people[1], '+9')));
