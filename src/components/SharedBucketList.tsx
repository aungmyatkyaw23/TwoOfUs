import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Check, Circle, ListChecks, Pencil, Plus, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import type { BucketCategory, BucketItem } from "../types";

const CATEGORIES: BucketCategory[] = ["Dates", "Travel", "Food", "Cozy nights"];
type StatusFilter = "all" | "todo" | "done";
type Draft = Pick<BucketItem, "title" | "category" | "target_date" | "note">;

function formatTargetDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function SharedBucketList() {
  const [items, setItems] = useState<BucketItem[]>([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<BucketCategory>("Dates");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<BucketCategory | "all">("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    const db = client;
    let alive = true;
    const upsert = (incoming: BucketItem) => setItems((current) => {
      const exists = current.some((item) => item.id === incoming.id);
      return exists ? current.map((item) => item.id === incoming.id ? incoming : item) : [incoming, ...current];
    });
    async function loadItems() {
      const { data, error } = await db.from("shared_bucket_items").select("*").order("created_at", { ascending: false });
      if (!alive) return;
      if (error) setMessage("Couldn’t load your shared list.");
      else setItems(data ?? []);
      setLoaded(true);
    }
    void loadItems();
    const channel = db.channel("twoofus-bucket-updates", { config: { private: true } })
      .on("postgres_changes", { event: "*", schema: "public", table: "shared_bucket_items" }, (payload) => {
        if (payload.eventType === "DELETE") {
          const removed = payload.old as { id?: string };
          if (removed.id) setItems((current) => current.filter((item) => item.id !== removed.id));
        } else {
          upsert(payload.new as BucketItem);
        }
      })
      .subscribe();
    return () => { alive = false; void db.removeChannel(channel); };
  }, []);

  const completedCount = useMemo(() => items.filter((item) => item.is_done).length, [items]);
  const filteredItems = useMemo(() => items.filter((item) => {
    const matchesStatus = statusFilter === "all" || (statusFilter === "done" ? item.is_done : !item.is_done);
    const matchesCategory = categoryFilter === "all" || item.category === categoryFilter;
    return matchesStatus && matchesCategory;
  }), [items, statusFilter, categoryFilter]);

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = supabase;
    const cleanTitle = title.trim();
    if (!client || !cleanTitle || adding) return;
    setAdding(true);
    setMessage("");
    const { data, error } = await client.from("shared_bucket_items").insert({ title: cleanTitle, category }).select("*").single();
    if (error) setMessage("Couldn’t add that idea. Please try again.");
    else if (data) { setItems((current) => current.some((item) => item.id === data.id) ? current : [data, ...current]); setTitle(""); }
    setAdding(false);
  }

  async function toggleItem(item: BucketItem) {
    const client = supabase;
    if (!client || busyId) return;
    setBusyId(item.id);
    const { data, error } = await client.from("shared_bucket_items").update({ is_done: !item.is_done, updated_at: new Date().toISOString() }).eq("id", item.id).select("*").single();
    if (error) setMessage("Couldn’t update that item.");
    else if (data) setItems((current) => current.map((currentItem) => currentItem.id === data.id ? data : currentItem));
    setBusyId(null);
  }

  function beginEdit(item: BucketItem) {
    setEditingId(item.id);
    setDraft({ title: item.title, category: item.category, target_date: item.target_date ?? "", note: item.note ?? "" });
    setMessage("");
  }

  async function saveEdit(id: string) {
    const client = supabase;
    const cleanTitle = draft?.title.trim();
    if (!client || !draft || !cleanTitle || busyId) return;
    setBusyId(id);
    const { data, error } = await client.from("shared_bucket_items").update({
      title: cleanTitle,
      category: draft.category,
      target_date: draft.target_date || null,
      note: draft.note?.trim() || null,
      updated_at: new Date().toISOString(),
    }).eq("id", id).select("*").single();
    if (error) setMessage("Couldn’t save those changes.");
    else if (data) { setItems((current) => current.map((item) => item.id === id ? data : item)); setEditingId(null); setDraft(null); }
    setBusyId(null);
  }

  async function deleteItem(id: string) {
    const client = supabase;
    if (!client || busyId) return;
    setBusyId(id);
    const { error } = await client.from("shared_bucket_items").delete().eq("id", id);
    if (error) setMessage("Couldn’t remove that idea.");
    else setItems((current) => current.filter((item) => item.id !== id));
    setBusyId(null);
  }

  return (
    <section className="bucket-card" aria-labelledby="bucket-heading">
      <div className="bucket-header">
        <div className="bucket-title-wrap"><span className="bucket-icon"><ListChecks size={20} /></span><div><p className="eyebrow">THINGS TO DREAM UP TOGETHER</p><h2 id="bucket-heading">Shared Bucket List</h2></div></div>
        <div className="bucket-progress-copy"><strong>{completedCount} / {items.length}</strong><span>completed</span></div>
      </div>
      <div className="bucket-progress-track" role="progressbar" aria-label="Bucket list completion" aria-valuemin={0} aria-valuemax={items.length || 1} aria-valuenow={completedCount}>
        <span style={{ width: `${items.length ? completedCount / items.length * 100 : 0}%` }} />
      </div>

      <form className="bucket-quick-add" onSubmit={(event) => void addItem(event)}>
        <label className="sr-only" htmlFor="bucket-new-title">Add an idea</label>
        <input id="bucket-new-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Add something you want to do together…" maxLength={120} required />
        <label className="sr-only" htmlFor="bucket-new-category">Category</label>
        <select id="bucket-new-category" value={category} onChange={(event) => setCategory(event.target.value as BucketCategory)}>
          {CATEGORIES.map((itemCategory) => <option key={itemCategory} value={itemCategory}>{itemCategory}</option>)}
        </select>
        <button type="submit" className="bucket-add-button" disabled={!title.trim() || adding}><Plus size={17} /> Add</button>
      </form>

      <div className="bucket-filters">
        <div className="bucket-status-filters" aria-label="Filter items by status">
          {(["all", "todo", "done"] as const).map((filter) => <button key={filter} type="button" className={statusFilter === filter ? "active" : ""} onClick={() => setStatusFilter(filter)} aria-pressed={statusFilter === filter}>{filter === "todo" ? "To Do" : filter === "done" ? "Done" : "All"}</button>)}
        </div>
        <label className="bucket-category-filter"><span>Category</span><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as BucketCategory | "all")}>
          <option value="all">All ideas</option>{CATEGORIES.map((itemCategory) => <option key={itemCategory} value={itemCategory}>{itemCategory}</option>)}
        </select></label>
      </div>

      {message && <p className="bucket-message" role="status">{message}</p>}
      <div className="bucket-items" aria-live="polite">
        {!loaded ? <div className="bucket-empty">Opening your shared list…</div>
          : filteredItems.length === 0 ? <div className="bucket-empty">{items.length ? "Nothing in this filter yet." : "Your shared dreams will land here."}</div>
          : filteredItems.map((item) => editingId === item.id && draft ? <form className="bucket-item-edit" key={item.id} onSubmit={(event) => { event.preventDefault(); void saveEdit(item.id); }}>
              <input className="bucket-edit-title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} maxLength={120} aria-label="Idea title" required />
              <div className="bucket-edit-grid">
                <label>Category<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as BucketCategory })}>{CATEGORIES.map((itemCategory) => <option key={itemCategory} value={itemCategory}>{itemCategory}</option>)}</select></label>
                <label>Target date<input type="date" value={draft.target_date ?? ""} onChange={(event) => setDraft({ ...draft, target_date: event.target.value })} /></label>
                <label className="bucket-note-field">Note<textarea value={draft.note ?? ""} onChange={(event) => setDraft({ ...draft, note: event.target.value })} maxLength={500} rows={2} /></label>
              </div>
              <div className="bucket-edit-actions"><button className="bucket-save-button" type="submit" disabled={!draft.title.trim() || busyId === item.id}>Save</button><button className="bucket-cancel-button" type="button" onClick={() => { setEditingId(null); setDraft(null); }}>Cancel</button></div>
            </form>
            : <article className={`bucket-item ${item.is_done ? "is-done" : ""}`} key={item.id}>
              <button className="bucket-check" role="checkbox" aria-checked={item.is_done} aria-label={`${item.is_done ? "Mark as to do" : "Mark complete"}: ${item.title}`} onClick={() => void toggleItem(item)} disabled={busyId === item.id}>{item.is_done ? <Check size={16} /> : <Circle size={19} />}</button>
              <div className="bucket-item-copy"><div className="bucket-item-title-line"><h3>{item.title}</h3><span className={`bucket-category-pill category-${item.category.toLowerCase().replaceAll(" ", "-")}`}>{item.category}</span></div>
                {(item.target_date || item.note) && <div className="bucket-item-meta">{item.target_date && <time dateTime={item.target_date}>{formatTargetDate(item.target_date)}</time>}{item.note && <span>{item.note}</span>}</div>}
              </div>
              <div className="bucket-item-actions"><button type="button" aria-label={`Edit ${item.title}`} onClick={() => beginEdit(item)}><Pencil size={16} /></button><button type="button" aria-label={`Delete ${item.title}`} onClick={() => void deleteItem(item.id)} disabled={busyId === item.id}><Trash2 size={16} /></button></div>
            </article>)}
      </div>
      {!message && <p className="sr-only" role="status">{items.length} items, {completedCount} completed.</p>}
    </section>
  );
}
