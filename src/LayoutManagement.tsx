import { useState, type FormEvent } from "react";
import type { Layout } from "../railway.js";

type LayoutListProps = {
  layouts: readonly Pick<Layout, "id" | "name" | "owner_id" | "join_code">[];
  activeLayoutId?: string;
  ownerId?: string;
  onSelect: (layoutId: string) => void;
};

export function LayoutNavigation({
  layouts,
  activeLayoutId,
  ownerId,
  onSelect,
  onShare,
  onManage,
  onCreate,
}: LayoutListProps & {
  onShare?: () => void;
  onManage: () => void;
  onCreate: (name: string) => void;
}) {
  const [newLayoutName, setNewLayoutName] = useState("");

  const createLayout = (event: FormEvent): void => {
    event.preventDefault();
    const name = newLayoutName.trim();
    if (!name || !ownerId) return;
    onCreate(name);
    setNewLayoutName("");
  };

  return (
    <>
      <div className="layout-navigation">
        <nav className="layout-tabs" aria-label="Layouts">
          {layouts.map((layout, index) => (
            <button
              key={layout.id}
              type="button"
              data-testid="layout-tab"
              data-layout-id={layout.id}
              data-join-code={layout.join_code}
              className={layout.id === activeLayoutId ? "active" : ""}
              onClick={() => onSelect(layout.id)}
            >
              <span>{String(index + 1).padStart(2, "0")}</span>
              {layout.name}
            </button>
          ))}
        </nav>
        <a className="gallery-link" href="#gallery">Gallery</a>
        <button
          className="manage-layouts"
          type="button"
          aria-label="Manage layouts"
          onClick={onManage}
        >
          Manage
        </button>
        <button
          type="button"
          className="share-shortcut"
          onClick={() => {
            onShare?.();
            requestAnimationFrame(() => {
              document.querySelector("#sharing")?.scrollIntoView({ block: "nearest" });
              document.getElementById("layout-invite-link")?.focus();
            });
          }}
        >
          Share
        </button>
      </div>
      <form className="new-layout" onSubmit={createLayout}>
        <label htmlFor="new-layout-name">New layout</label>
        <div>
          <input
            id="new-layout-name"
            aria-label="New layout name"
            value={newLayoutName}
            onChange={(event) => setNewLayoutName(event.target.value)}
            placeholder="Kitchen table"
          />
          <button type="submit" disabled={!newLayoutName.trim()}>
            Create
          </button>
        </div>
      </form>
    </>
  );
}

export function LayoutManager({
  layouts,
  activeLayoutId,
  ownerId,
  onSelect,
  confirmDeleteId,
  onClose,
  onRename,
  onDelete,
}: LayoutListProps & {
  confirmDeleteId?: string;
  onClose: () => void;
  onRename: (layoutId: string, name: string) => void;
  onDelete: (layoutId: string) => void;
}) {
  const renameLayout = (event: FormEvent<HTMLFormElement>, layoutId: string): void => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!name) return;
    onRename(layoutId, name);
  };

  return (
    <div className="layout-manager-backdrop">
      <section
        className="layout-manager"
        role="dialog"
        aria-modal="true"
        aria-labelledby="layout-manager-title"
        data-testid="layout-manager"
      >
        <header>
          <div>
            <p>Railway plans</p>
            <h2 id="layout-manager-title">Manage layouts</h2>
          </div>
          <button
            type="button"
            aria-label="Close layout manager"
            onClick={onClose}
          >
            Close
          </button>
        </header>
        <div className="layout-manager-list">
          {layouts.map((layout, index) => {
            const owned = layout.owner_id === ownerId;
            const confirmingDelete = confirmDeleteId === layout.id;
            return (
              <article
                key={layout.id}
                className={layout.id === activeLayoutId ? "active" : ""}
              >
                <button
                  className="layout-manager-switch"
                  type="button"
                  onClick={() => onSelect(layout.id)}
                >
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <strong>{layout.name}</strong>
                  <small>
                    {layout.id === activeLayoutId ? "Current" : owned ? "Mine" : "Shared"}
                  </small>
                </button>
                <form onSubmit={(event) => renameLayout(event, layout.id)}>
                  <input
                    name="name"
                    aria-label={`Rename ${layout.name}`}
                    defaultValue={layout.name}
                    disabled={!owned}
                  />
                  <button type="submit" disabled={!owned}>
                    Save
                  </button>
                </form>
                <button
                  className={confirmingDelete ? "confirm-delete" : "delete-layout"}
                  type="button"
                  aria-label={`${confirmingDelete ? "Confirm delete" : "Delete"} ${layout.name}`}
                  disabled={!owned || layouts.length === 1}
                  onClick={() => onDelete(layout.id)}
                >
                  {confirmingDelete ? "Delete now" : "Delete"}
                </button>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
