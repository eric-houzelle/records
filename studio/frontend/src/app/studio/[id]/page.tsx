import { Suspense } from "react";
import { RequireAuth } from "@/components/site/RequireAuth";
import { StudioLoading, StudioView } from "@/components/studio/Studio";

export default function StudioPage({ params }: PageProps<"/studio/[id]">) {
  return (
    <RequireAuth>
      <Suspense fallback={<StudioLoading />}>
        {params.then(({ id }) => <StudioView id={id} />)}
      </Suspense>
    </RequireAuth>
  );
}
