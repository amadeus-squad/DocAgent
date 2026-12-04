import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultDesign, designById, designFromCommand, designs } from './themes.js';

test('offers ten distinct numbered designs with design 5 selected by default', () => {
  assert.equal(designs.length, 10);
  assert.deepEqual(designs.map(design => design.id), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  assert.equal(defaultDesign, '5');
  assert.equal(designById(defaultDesign)?.name.fr, 'Quicky');
  assert.equal(new Set(designs.map(design => design.swatches[0])).size, 10);
  for (const design of designs) {
    assert.ok(design.name.fr && design.name.en && design.name.ar);
    assert.equal(designFromCommand(` /${design.id} `), design);
  }
});

test('does not interpret other chat content as a design command', () => {
  for (const value of ['', '5', '/0', '/11', '/01', '/1 merci', '/2\n/question', '/100']) {
    assert.equal(designFromCommand(value), undefined);
  }
});
