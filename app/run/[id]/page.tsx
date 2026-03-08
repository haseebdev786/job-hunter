"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

export default function RunPageRedirect() {
  const router = useRouter();
  const params = useParams<{ id: string }>();

  useEffect(() => {
    if (params?.id) {
      router.replace(`/?run=${params.id}`);
    }
  }, [params, router]);

  return null;
}

