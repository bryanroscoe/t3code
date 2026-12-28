import {
  listProjectBuckets,
  projectBucketName,
  projectBucketScopeKey,
} from "@t3tools/client-runtime/state/project-buckets";
import { PROJECT_BUCKET_NAME_MAX_LENGTH } from "@t3tools/contracts/settings";
import { T, useGT } from "gt-react";
import { useState } from "react";

import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { setProjectBucket } from "../../state/projectBuckets";
import { textDirection } from "../../textDirection";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { useSettingsScope } from "./SettingsScopeContext";

const NO_BUCKET = "none";
const NEW_BUCKET = "new";

/** Files a whole project under a bucket, whichever checkout the page shows. */
export function ProjectBucketSelect({
  group,
  size = "sm",
}: {
  readonly group: Pick<SidebarProjectSnapshot, "projectKey" | "displayName" | "bucket">;
  readonly size?: "sm" | "xs";
}) {
  const gt = useGT();
  const { groups } = useSettingsScope();
  const checkouts =
    groups.find((candidate) => candidate.projectKey === group.projectKey)?.memberProjects ?? [];
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  const inUse = listProjectBuckets(groups);
  const selectedKey = group.bucket === undefined ? NO_BUCKET : projectBucketScopeKey(group.bucket);
  // An archived project can be the last one in its bucket.
  const buckets =
    group.bucket === undefined || inUse.some((bucket) => bucket.key === selectedKey)
      ? inUse
      : [...inUse, { key: selectedKey, name: group.bucket }];

  const newName = projectBucketName(name);
  return (
    <>
      <Select
        value={selectedKey}
        onValueChange={(value) => {
          if (value === NEW_BUCKET) {
            setName("");
            setNaming(true);
            return;
          }
          if (value === null || value === selectedKey) return;
          setProjectBucket(checkouts, buckets.find((bucket) => bucket.key === value)?.name ?? null);
        }}
      >
        <SelectTrigger size={size} aria-label={gt`Bucket for ${{ project: group.displayName }}`}>
          <SelectValue>
            {group.bucket === undefined ? (
              gt`No bucket`
            ) : (
              <span dir={textDirection(group.bucket)}>{group.bucket}</span>
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup align="end" alignItemWithTrigger={false}>
          <SelectItem value={NO_BUCKET}>
            <T>No bucket</T>
          </SelectItem>
          {buckets.map((bucket) => (
            <SelectItem key={bucket.key} value={bucket.key}>
              <span dir={textDirection(bucket.name)}>{bucket.name}</span>
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem hideIndicator value={NEW_BUCKET}>
            <T>New bucket…</T>
          </SelectItem>
        </SelectPopup>
      </Select>
      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogPopup className="sm:max-w-md">
          <form
            className="flex min-h-0 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              if (newName === null) return;
              setNaming(false);
              const key = projectBucketScopeKey(newName);
              setProjectBucket(
                checkouts,
                buckets.find((bucket) => bucket.key === key)?.name ?? newName,
              );
            }}
          >
            <DialogHeader>
              <DialogTitle>{gt`New bucket for ${{ project: group.displayName }}`}</DialogTitle>
            </DialogHeader>
            <DialogPanel>
              <Input
                aria-label={gt`Bucket name`}
                autoFocus
                placeholder={gt`Bucket name`}
                value={name}
                maxLength={PROJECT_BUCKET_NAME_MAX_LENGTH}
                onChange={(event) => setName(event.target.value)}
              />
            </DialogPanel>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNaming(false)}>
                <T>Cancel</T>
              </Button>
              <Button type="submit" disabled={newName === null}>
                <T>Create bucket</T>
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  );
}
