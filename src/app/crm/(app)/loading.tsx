import { ListPageSkeleton } from "@/components/crm/skeletons";

/** Shown by Next.js while a CRM page is loading during navigation. */
export default function CrmLoading() {
  return <ListPageSkeleton rows={10} />;
}
