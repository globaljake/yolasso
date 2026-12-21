// node checks/voice.mjs : how replies are turned into words to say.
import { spoken, inWords } from '../helpers/voice.mjs';
const cases = {
  'Missing a comma on line 212.': 'Missing a comma on line two hundred and twelve.',
  'It returns a 404 on port 6379, since 2.4.1.': 'It returns a 404 on port 6379, since 2.4.1.',
  'About 27,329 rows': 'About twenty seven thousand three hundred and twenty nine rows.',
  '**Done**: see `src/app/login.ts` (again)': 'Done: see a file path, again.',
  'Postgres is up, Redis is not': 'Post gress is up, Reddis is not.',
  '- one\n- two 🎉': 'one. two.',
  'It costs $212 at 12:15.': 'It costs $212 at 12:15.',
  '```js\nlet a = 1\n```': '',
  // Addresses are never read out.
  'Look at https://example.com/a/b?c=1, then tell me.': 'Look at a link, then tell me.',
  'It is (https://example.com/x_(y)).': 'It is, a link.',
  'See [the pull request](https://example.com/x_(y)) and [https://a.io/b](https://a.io/b).': 'See the pull request and a link.',
  'It is on www.example.com/x or github.com/acme/shop/pull/42.': 'It is on a link or a link.',
  '**https://example.com**': 'a link.',
  'http://localhost:3000': 'a link.',
  "It's open.\nhttps://example.com/acme/shop/pull/42": "It's open.",
  "It's open.\n\n[Pull request 42](https://example.com/42)\n": "It's open.",
  "Two of them.\n- https://example.com/1\n- <https://example.com/2>": 'Two of them.',
  "First:\nhttps://example.com/1\nWant more?": 'First: a link. Want more?',
};
let bad = 0;
for (const [i, want] of Object.entries(cases)) { const got = spoken(i); if (got !== want) { bad++; console.log(`FAIL ${JSON.stringify(i)}\n  got  ${got}\n  want ${want}`); } }
const long = spoken('This is one sentence of ten words in all, friend. '.repeat(12)); if (!/more on screen\.$/.test(long) || long.split(' ').length > 40) { bad++; console.log('FAIL long:', long); }
for (const pages of ['a '.repeat(5000), 'one, two and '.repeat(3000) + 'done. Ok.']) { const n = spoken(pages).split(' ').length; if (n > 80) { bad++; console.log('FAIL endless sentence:', n, 'words'); } }
console.log(bad ? `${bad} failed` : 'ok', inWords(1000212));
