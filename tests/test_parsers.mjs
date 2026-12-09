import assert from 'node:assert/strict';
import {parseBibTeX,toBibTeX,safeUrl,csv,validateState} from '../app/lib.js';
import fs from 'node:fs';

const text=String.raw`@comment{This is not a reference}
@article{first,
  title = {A {nested} title, with a comma},
  author = {First, Alice and Second, Bob},
  year = "2021",
  doi = {https://doi.org/10.1000/example},
  journal = {A Journal},
  note = {Keep {this nested} original field}
}
@inproceedings{second,
 title = "A quoted title",
 author = {Someone, C},
 year = 2022,
 url = {https://example.org/paper}
}`;
const parsed=parseBibTeX(text);
assert.equal(parsed.length,2);
assert.equal(parsed[0].title,'A nested title, with a comma');
assert.equal(parsed[0].doi,'10.1000/example');
assert.equal(parsed[0].importedFields.note,'Keep {this nested} original field');
assert.equal(toBibTeX(parsed[0]),parsed[0].bibtex);
assert.equal(parsed[1].year,'2022');
assert.throws(()=>parseBibTeX('@article{broken, title={open}'),/unclosed/);
assert.equal(safeUrl('javascript:alert(1)'),'');
assert.equal(safeUrl('https://doi.org/10.1000/example'),'https://doi.org/10.1000/example');
assert.equal(csv([['a,b','a"b','a\nb']]),'"a,b","a""b","a\nb"');
const seed=JSON.parse(fs.readFileSync(new URL('./fixtures/sample-state.json',import.meta.url),'utf8'));
assert.equal(validateState(seed),seed);
assert.throws(()=>validateState({...seed,project:{title:'Broken'}}),/missing/);
console.log('BibTeX nested fields, original preservation, invalid input, URL escaping, CSV, and plan validation passed.');
