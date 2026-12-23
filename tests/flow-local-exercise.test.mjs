import {it,expect} from 'vitest';
import {executeAutomation} from '../apps/api/src/modules/automations/engine.ts';
import {exerciseLocal} from '../scripts/operations/flow-local-exercise.mjs';

it('verifies all four local projections, bot transfer and human callback with no production dependencies',async()=>{
 expect(await exerciseLocal(executeAutomation)).toEqual({local:4,localPaths:19,external:10,bot:6,posts:0});
});
