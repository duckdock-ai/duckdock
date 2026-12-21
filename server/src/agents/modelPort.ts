import type { ModelPort, TurnEvent, TurnRequest } from './adapters/duckdock/transcript.js';
import type { ModelShape } from './modelEffort.js';
import { forgetProfile, grownWindow, limitsOf, modelProfile, modelProperties, type ModelPlace } from './modelLimits.js';
import { steadyTurn, type Quiet } from './modelRetry.js';

export type ShapedTurn = (request: TurnRequest, output: number, quiet: Quiet, shape: ModelShape) => AsyncGenerator<TurnEvent>;

export function modelPort(place: ModelPlace, turn: ShapedTurn): ModelPort {
  return {
    limits: async (model) => limitsOf(await modelProfile(place, model)),
    turn: async function* (request, output) {
      const shape = await modelProfile(place, request.model);
      yield* steadyTurn(request, (attempt, quiet) => turn(attempt, output, quiet, shape));
    },
    grow: async (model) => {
      if (!(await grownWindow(place.baseUrl, model))) return null;
      forgetProfile(place, model);
      return limitsOf(await modelProfile(place, model));
    },
    properties: (model) => modelProperties(place, model),
  };
}
