//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { ConnectorsRayfinClient } from "@microsoft/rayfin-client";

import {
    connectorConfigs,
    connectorRuntimes,
    type AppConnectorsSchema,
} from "./connectors";

type RetailClient = ConnectorsRayfinClient<
    Record<string, never>,
    Record<string, never>,
    AppConnectorsSchema
>;

let _client: RetailClient | undefined;

/**
 * Returns the pre-configured RayfinClient singleton.
 */
export function getRayfinClient(): RetailClient {
    if (!_client) {
        const apiUrl = import.meta.env.VITE_RAYFIN_API_URL;
        const publishableKey = import.meta.env.VITE_RAYFIN_PUBLISHABLE_KEY;

        if (!apiUrl || !publishableKey) {
            throw new Error(`Missing required env vars for creating rayfin client - run 'npx rayfin up'`);
        }

        _client = new ConnectorsRayfinClient<
            Record<string, never>,
            Record<string, never>,
            AppConnectorsSchema
        >(
            {
                baseUrl: apiUrl,
                publishableKey,
                authStorage: true,
                useProxy: false,
                connectors: connectorConfigs,
            },
            connectorRuntimes,
        );
    }

    return _client;
}