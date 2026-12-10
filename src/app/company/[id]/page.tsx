"use client";

import { Suspense } from "react";
import { CompanyView } from "@/components/CompanyView";
import { Loading } from "@/components/ui";

export default function CompanyPage() {
  return (
    <Suspense fallback={<Loading />}>
      <CompanyView />
    </Suspense>
  );
}
