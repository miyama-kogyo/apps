import {test} from 'node:test';
import assert from 'node:assert/strict';
import {messages,t,setLanguage,getLanguage,locale} from '../line_drop_i18n.mjs';
test('every UI message has three translations with matching parameters',()=>{
  const keys=text=>[...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort();
  for(const [source,translations] of Object.entries(messages)){assert.equal(translations.length,3,source);for(const text of translations){assert(text.trim(),source);assert.deepEqual(keys(text),keys(source),source);}}
});
test('Japanese default, supported locales, and user data preserved',()=>{
  setLanguage('unknown');assert.equal(getLanguage(),'ja');assert.equal(t('廃却品カウント'),'廃却品カウント');
  for(const code of ['th','pt','en']){setLanguage(code);assert.notEqual(t('廃却品カウント'),'廃却品カウント');assert.equal(t('4G ライン1'),'4G ライン1');assert(t('{count}個',{count:4}).includes('4'));assert(locale());}
  setLanguage('ja');
});
