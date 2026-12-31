import {test} from 'node:test'
import assert from 'node:assert/strict'
import {distance,ciede2000,engine} from './colour-distance.mjs'

test('D65 CIEDE2000 controls and the blue/yellow reference',()=>{
  // Sharma et al., supplementary data, chromatic and achromatic controls.
  for (const [left,right,expected] of [
    [[50,2.6772,-79.7751],[50,0,-82.7485],2.0425],
    [[50,0,0],[50,-1,2],2.3669],
    [[50,2.49,-.001],[50,-2.49,.0011],7.2195],
  ]) {
    assert(Math.abs(ciede2000(left,right)-expected) <= .00005)
    assert(Math.abs(ciede2000(right,left)-expected) <= .00005)
  }
  const args=[0x1b3a8a,0xe8c547,.5], reference=0x639459
  assert.equal(engine.abi(),1)
  const legacy=distance(engine.legacy_mix(...args),reference)
  const next=distance(engine.mix(...args),reference)
  assert(legacy>25 && legacy<25.2)
  assert.equal(next,0)
  assert(next<legacy)
})
