import { Driver } from "./driver.js";
import { ServiceRun, validateService, type Service } from "./services.js";
import {
  placeTrain,
  type TrainPlacement,
  type TrackPlacement,
} from "./track-model.js";

export type Weather = "clear" | "rain" | "mist";

export function serviceDriver(
  service: Service,
  pieces: TrackPlacement[],
  train?: TrainPlacement,
) {
  const issue = validateService(service, pieces);
  if (issue) throw new Error(issue);
  const origin = pieces.find((piece) => piece.id === service.stops[0].pieceId)!;
  const placement = placeTrain(origin);
  const driver = new Driver(
    {
      ...placement,
      id: train?.id ?? placement.id,
      style: train?.style ?? "classic",
      ownerId: train?.ownerId,
      direction: service.direction,
    },
    pieces,
  );
  driver.run = new ServiceRun(service, pieces);
  driver.enable();
  return driver;
}
