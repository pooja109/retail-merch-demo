import { getRayfinClient } from "./rayfin-client";

export interface QueryTable {
    columns: { name: string; dataType: string }[];
    rows: unknown[][];
}

export type RetailQueryResult = Awaited<
    ReturnType<
        ReturnType<typeof getRayfinClient>["connectors"]["retailmerchandizing"]["executeQuery"]
    >
>;

export function requireSuccess(result: RetailQueryResult): QueryTable {
    if (result.status === "error") {
        const hint = result.error.recoveryHint ? ` ${result.error.recoveryHint}` : "";
        throw new Error(`${result.error.message}${hint} Request ID: ${result.requestId}`);
    }
    return result.table;
}

export function toRecords(table: QueryTable): Record<string, unknown>[] {
    return table.rows.map((row) =>
        Object.fromEntries(table.columns.map((column, index) => [column.name, row[index]])),
    );
}

export function asNumber(value: unknown): number {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

export function formatDateKey(value: number, options?: Intl.DateTimeFormatOptions): string {
    const text = String(value);
    if (!/^\d{8}$/.test(text)) return text;
    const date = new Date(
        Number(text.slice(0, 4)),
        Number(text.slice(4, 6)) - 1,
        Number(text.slice(6, 8)),
    );
    return new Intl.DateTimeFormat(
        "en-US",
        options ?? { month: "short", day: "numeric" },
    ).format(date);
}
