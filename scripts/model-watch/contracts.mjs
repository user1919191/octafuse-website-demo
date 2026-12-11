import assert from 'node:assert/strict';
import { stable } from '../catalog-watch/core.mjs';
export const locales = ['en', 'zh', 'ja', 'ko'];
const positive = v => Number.isSafeInteger(v) && v > 0;
const amount = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
function keys(o, allowed) { assert.ok(o && typeof o === 'object' && !Array.isArray(o)); assert.ok(Object.keys(o).every(k => allowed.includes(k)), 'Unknown contract key'); }
export function validateProfile(p) {
  keys(p, ['tiers', 'schedule', 'audio_billing_mode', 'audio', 'image_billing_mode', 'image']);
  if (p.tiers) {
    assert.ok(Array.isArray(p.tiers) && p.tiers.length > 0 && p.tiers.length <= 32, 'Empty/oversized tiers'); let last = 0;
    p.tiers.forEach((t, i) => {
      keys(t, ['upto','input_price','output_price','cache_read_price','cache_write_price','image_input_price','image_input_cache_price','image_output_price']);
      assert.ok(t.upto === null ? i === p.tiers.length - 1 : positive(t.upto) && t.upto > last, 'Invalid tier boundary'); last = t.upto;
      assert.ok(amount(t.input_price) && amount(t.output_price), 'Missing mandatory tier price');
      for (const [k,v] of Object.entries(t)) if (k.endsWith('_price')) assert.ok(v === null || amount(v), 'Invalid price');
    });
  }
  if (p.schedule) {
    assert.ok(p.tiers && Array.isArray(p.schedule) && p.schedule.length, 'Invalid schedule');
    for (const s of p.schedule) {
      keys(s,['start','end','days','factor']);
      assert.ok([s.start,s.end].every(t=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)) && s.start < s.end, 'Invalid schedule time');
      assert.ok(amount(s.factor) && s.factor > 0 && Array.isArray(s.days) && s.days.length && s.days.every(d=>Number.isInteger(d)&&d>=1&&d<=7), 'Invalid schedule values');
    }
    for (let i=0;i<p.schedule.length;i++) for(let j=i+1;j<p.schedule.length;j++) {
      const a=p.schedule[i], b=p.schedule[j]; assert.ok(!(a.days.some(d=>b.days.includes(d))&&a.start<b.end&&b.start<a.end),'Overlapping schedule');
    }
  }
  if (p.audio_billing_mode) {
    assert.ok(['token','per_second','per_character'].includes(p.audio_billing_mode));
    if (p.audio_billing_mode==='token') assert.ok(p.tiers?.length);
    else { const seconds=p.audio_billing_mode==='per_second'; keys(p.audio,seconds?['price_per_second','minimum_seconds']:['price_per_character','minimum_characters']);
      assert.ok(amount(p.audio[seconds?'price_per_second':'price_per_character']) && amount(p.audio[seconds?'minimum_seconds':'minimum_characters']), 'Incomplete audio prices'); }
  }
  if (p.image_billing_mode) {
    assert.ok(['token','per_image'].includes(p.image_billing_mode));
    if (p.image_billing_mode==='token') assert.ok(p.tiers?.length);
    else { keys(p.image,['default','by_size','by_quality','by_quality_size','input','uncertain_result_policy']);
      assert.ok(amount(p.image.default) && ['requested','zero'].includes(p.image.uncertain_result_policy),'Incomplete image profile');
      for(const k of ['by_size','by_quality','by_quality_size','input']) if(p.image[k]) for(const v of Object.values(p.image[k]))assert.ok(amount(v),'Invalid image variant price'); }
  }
  assert.ok(p.tiers || p.audio || p.image, 'Missing billing shape');
}
export function validateModel(m, vendors, {newEntry=false}={}) {
  keys(m,['id','display_name','description','i18n','vendor','context_window','max_tokens','pricing','modalities','released','retired','suggested_provider_model_name']);
  assert.ok(typeof m.id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,160}$/.test(m.id)&&vendors.has(m.vendor),'Invalid identity');
  assert.ok(typeof m.display_name==='string'&&m.display_name.trim(),'Missing display name');
  for(const k of ['context_window','max_tokens']) if(m[k]!==undefined&&m[k]!==null) assert.ok(positive(m[k]),'Invalid specification');
  keys(m.pricing,['usd','cny']);assert.ok(Object.keys(m.pricing).length,'At least one currency required');
  for(const p of Object.values(m.pricing))validateProfile(p);
  keys(m.modalities,['input','output']);
  for(const k of ['input','output'])assert.ok(Array.isArray(m.modalities[k])&&m.modalities[k].length&&m.modalities[k].every(v=>['text','image','audio','video','file','embedding'].includes(v)),'Invalid modality');
  if(newEntry){
    assert.ok(typeof m.description==='string'&&m.description.trim());keys(m.i18n,locales);assert.ok(locales.every(k=>typeof m.i18n[k]==='string'&&m.i18n[k].trim()),'Missing localized copy');
    if(stable(m.modalities.output)===stable(['text'])&&!m.modalities.input.includes('audio')) assert.ok(positive(m.context_window)&&positive(m.max_tokens),'New text model requires evidenced context/output limits');
  }
  return true;
}
