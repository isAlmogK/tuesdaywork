import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

test("a file attached to an update shows in the update and in the item's Files tab", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Files Team", workspace: "Ops", board: "Launch" });

  const add = page.getByLabel("Add item to Tasks");
  await add.fill("Write launch post");
  await add.press("Enter");
  const row = page.getByRole("row", { name: /Write launch post/ });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // The item name opens the side panel (a sheet, so a dialog); its menu button has a longer name.
  await row.getByRole("button", { name: "Write launch post", exact: true }).click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("tab", { name: "Updates" })).toBeVisible();

  // The paperclip opens a hidden file input, so pick the file through the file chooser it opens.
  const chooser = page.waitForEvent("filechooser");
  await panel.getByRole("button", { name: "Attach files" }).click();
  await (await chooser).setFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("launch notes") });

  // The chip uploads at once; Post stays off until it has.
  const chips = panel.getByRole("list", { name: "Files to attach" });
  await expect(chips.getByRole("listitem").filter({ hasText: "notes.txt" })).toBeVisible();
  await expect(chips.getByText("Uploading…")).toHaveCount(0);
  await panel.getByLabel("Write an update").fill("Notes for the launch");
  const post = panel.getByRole("button", { name: "Post update" });
  await expect(post).toBeEnabled();
  await post.click();

  // The posted update carries the file as a chip that downloads it; the composer's chips are gone.
  const update = panel.getByRole("listitem").filter({ hasText: "Notes for the launch" });
  await expect(update.getByRole("link", { name: /notes\.txt/ })).toBeVisible();
  await expect(chips).toHaveCount(0);

  // The Files tab lists it and says where it lives.
  await panel.getByRole("tab", { name: "Files" }).click();
  const listed = panel.getByRole("list", { name: "Files on this item" }).getByRole("link", { name: /notes\.txt/ });
  await expect(listed).toBeVisible();
  await expect(listed).toContainText("In an update");
});
