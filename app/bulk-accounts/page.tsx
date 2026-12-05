import React from "react";
import type { Metadata } from "next";

import TopBar from "../components/TopBar";
import Navbar1 from "../components/Navbar1";
import Footer from "../components/Footer";
import BulkAccountsLanding from "./BulkAccountsLanding";

export const metadata: Metadata = {
  title: "Bulk Accounts — Buy Accounts in Bulk, Delivered Instantly",
  description:
    "Buy many accounts of the same type in one order. Browse by category, choose your quantity, pay once from your Topnotchlogs wallet in naira, and get your logins instantly.",
};

export default function BulkAccountsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <TopBar />
      <Navbar1 />

      <main className="flex-1">
        <BulkAccountsLanding />
      </main>

      <Footer />
    </div>
  );
}
