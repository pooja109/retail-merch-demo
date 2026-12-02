import { fabricSemanticModel } from "@microsoft/rayfin-connector-fabric-semanticmodel";
import type { ConnectorsRuntime } from "@microsoft/rayfin-connectors";

import {
    connectorConfig as retailmerchandizingConfig,
    type RetailmerchandizingSchema,
} from "../../rayfin/connectors/retailmerchandizing/schema";

export type AppConnectorsSchema = {
    retailmerchandizing: RetailmerchandizingSchema;
};

export const connectorConfigs = {
    retailmerchandizing: retailmerchandizingConfig,
};

export const connectorRuntimes: ConnectorsRuntime = {
    retailmerchandizing: fabricSemanticModel(),
};
