//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { useEffect, useState } from "react";
import { BarChart3, PackageCheck } from "lucide-react";

import { InStoreReport } from "./InStoreReport";
import { RetailDashboard } from "./RetailDashboard";

function currentPage(): "overview" | "in-store" {
    return window.location.hash.startsWith("#/in-store") ? "in-store" : "overview";
}

function App() {
    const [page, setPage] = useState(currentPage);

    useEffect(() => {
        const updatePage = () => setPage(currentPage());
        window.addEventListener("hashchange", updatePage);
        return () => window.removeEventListener("hashchange", updatePage);
    }, []);

    return (
        <>
            <a
                href="#main-content"
                className="fixed left-4 top-3 z-50 -translate-y-20 rounded-lg bg-white px-4 py-2 text-300 font-bold text-[#252525] shadow-8 focus:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
                Skip to content
            </a>
            <header className="sticky top-0 z-40 border-b border-[#4a0023] bg-[#62002e] text-white shadow-[0_3px_12px_rgba(98,0,46,0.22)]">
                <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8 lg:px-10">
                    <a
                        href="#/overview"
                        className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                        <span
                            className="grid size-10 shrink-0 place-items-center rounded-full border-2 border-white/85 font-heading text-500 font-extrabold italic"
                            aria-hidden="true"
                        >
                            R
                        </span>
                        <span className="min-w-0">
                            <span className="block truncate font-heading text-400 font-extrabold tracking-tight" translate="no">
                                Retail
                            </span>
                            <span className="block truncate text-100 font-semibold uppercase tracking-[0.16em] text-white/75">
                                Retail Insights
                            </span>
                        </span>
                    </a>
                    <nav aria-label="Primary navigation" className="flex items-center rounded-xl bg-black/20 p-1">
                        <a
                            href="#/overview"
                            aria-current={page === "overview" ? "page" : undefined}
                            className={`inline-flex touch-manipulation items-center gap-2 rounded-lg px-3 py-2 text-200 font-bold hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                                page === "overview" ? "bg-white text-[#62002e] hover:bg-white" : "text-white"
                            }`}
                        >
                            <BarChart3 className="size-4" aria-hidden="true" />
                            Overview
                        </a>
                        <a
                            href="#/in-store"
                            aria-current={page === "in-store" ? "page" : undefined}
                            className={`inline-flex touch-manipulation items-center gap-2 rounded-lg px-3 py-2 text-200 font-bold hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                                page === "in-store" ? "bg-white text-[#62002e] hover:bg-white" : "text-white"
                            }`}
                        >
                            <PackageCheck className="size-4" aria-hidden="true" />
                            In-Store Report
                        </a>
                    </nav>
                </div>
            </header>
            {page === "in-store" ? <InStoreReport /> : <RetailDashboard />}
        </>
    );
}

export default App;
