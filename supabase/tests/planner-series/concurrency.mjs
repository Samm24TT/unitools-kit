// Competing edits, removals and submissions in genuinely concurrent sessions.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  Session,
  as,
  change,
  create,
  occurrences,
  remove,
  target,
  tx,
  update,
} from "./database.mjs";

const same = assert.deepEqual;
const rename = (id, rows, title) =>
  update(
    id,
    rows.map((row) => change(row, { title })),
  );
const titles = (rows) => rows.map((row) => row.title);

export async function concurrency(db, results) {
  const check = (name, test) => results.check(name, test);
  const a = await db.account();
  const b = await db.account();
  const terminate = (session) =>
    db.ok(`select pg_terminate_backend(${session.pid}) is not null`);

  /**
   * `first` runs in an open transaction. `second` starts in another session and
   * must really wait for the first one. Then the first ends, by default with a
   * commit. Returns the second's result. A null account means no signed-in user.
   */
  async function race({
    first,
    second,
    end = "commit",
    firstAs = a,
    secondAs = a,
    waits = true,
  }) {
    const one = new Session(db.container, "first");
    const two = new Session(db.container, "second");
    try {
      await one.begin(firstAs);
      await two.begin(secondAs);
      const held = await one.run(first);
      assert.ok(!held.state, held.err);
      const pending = two.run(second);
      if (waits) same(await db.blockers(two.pid), [one.pid]);
      else await pending;
      await (end === "kill" ? terminate(one) : one.run(end));
      const result = await pending;
      await two.run(result.state ? "rollback" : "commit");
      return result;
    } finally {
      await Promise.all([one.end(), two.end()]);
    }
  }
  /** A new series, its id and its stored rows. */
  const make = async (count, more, owner = a) => {
    const id = await db.series(owner, count, more);
    return { id, rows: await db.rows(owner, id) };
  };

  await check("two edits of a series: the second waits and is refused", async () => {
    const { id, rows } = await make(26);
    const { state } = await race({
      first: rename(id, rows, "First"),
      second: rename(id, rows, "Second"),
    });
    assert.equal(state, "PT409");
    for (const row of await db.rows(a, id)) same([row.title, row.revision], ["First", 2]);
  });
  await check("edits listed in opposite orders do not deadlock", async () => {
    const { id, rows } = await make(26);
    const { state } = await race({
      first: rename(id, rows, "First"),
      second: rename(id, [...rows].reverse(), "Second"),
    });
    assert.equal(state, "PT409");
  });
  await check("edits of different events of a series both succeed", async () => {
    const { id, rows } = await make(4);
    const { state, err } = await race({
      first: rename(id, rows.slice(0, 2), "First"),
      second: rename(id, rows.slice(2), "Second"),
    });
    assert.ok(!state, err);
    same(titles(await db.rows(a, id)), ["First", "First", "Second", "Second"]);
  });
  const single = (row, title) =>
    `update public.planner_events set title = '${title}' where id = '${row.id}'
     and owner_id = '${a}' and revision = ${row.revision} returning id`;
  await check(
    "one event edited first: the series edit is refused as a whole",
    async () => {
      const { id, rows } = await make(3);
      const { state } = await race({
        first: single(rows[1], "Alone"),
        second: rename(id, rows, "Series"),
      });
      assert.equal(state, "PT409");
      same(titles(await db.rows(a, id)), [rows[0].title, "Alone", rows[2].title]);
    },
  );
  await check(
    "a series edited first: the M6 edit waits, then changes nothing",
    async () => {
      const { id, rows } = await make(3);
      const { state, out } = await race({
        first: rename(id, rows, "Series"),
        second: single(rows[1], "Alone"),
      });
      same([state, out], [undefined, ""]);
      same(titles(await db.rows(a, id)), ["Series", "Series", "Series"]);
    },
  );
  await check(
    "an event removed first: the edit is refused, nothing returns",
    async () => {
      const { id, rows } = await make(3);
      const { state } = await race({
        first: `delete from public.planner_events where id = '${rows[1].id}' and revision = 1`,
        second: rename(id, rows, "Series"),
      });
      assert.equal(state, "PT409");
      same(await db.rows(a, id), [rows[0], rows[2]]);
    },
  );
  await check("later events removed first: the edit is refused", async () => {
    const { id, rows } = await make(5);
    const { state } = await race({
      first: remove(id, rows.slice(2).map(target)),
      second: rename(id, rows, "Series"),
    });
    assert.equal(state, "PT409");
    same(await db.rows(a, id), rows.slice(0, 2));
  });
  await check(
    "an event edited first: the removal is refused, all events stay",
    async () => {
      const { id, rows } = await make(5);
      const { state } = await race({
        first: rename(id, [rows[4]], "Edited"),
        second: remove(id, rows.map(target)),
      });
      assert.equal(state, "PT409");
      same((await db.rows(a, id)).length, 5);
    },
  );
  await check("two removals: the second is refused", async () => {
    const { id, rows } = await make(5);
    const all = remove(id, rows.map(target));
    assert.equal((await race({ first: all, second: all })).state, "PT409");
    same(await db.rows(a, id), []);
  });
  await check("the same new series twice at once: one is saved", async () => {
    const id = randomUUID();
    const submit = create(id, occurrences(26));
    assert.equal((await race({ first: submit, second: submit })).state, "23505");
    same((await db.rows(a, id)).length, 26);
  });
  await check(
    "if the first submission fails, the waiting duplicate is saved",
    async () => {
      const id = randomUUID();
      const submit = create(id, occurrences(4));
      const { state, err } = await race({
        first: submit,
        second: submit,
        end: "rollback",
      });
      assert.ok(!state, err);
      same((await db.rows(a, id)).length, 4);
    },
  );
  await check("a killed session leaves nothing; the waiting edit succeeds", async () => {
    const { id, rows } = await make(26);
    const { state, err } = await race({
      first: rename(id, rows, "Killed"),
      second: rename(id, rows, "Second"),
      end: "kill",
    });
    assert.ok(!state, err);
    for (const row of await db.rows(a, id))
      same([row.title, row.revision], ["Second", 2]);
  });
  await check("a session killed after creating 26 events leaves none", async () => {
    const id = randomUUID();
    const session = new Session(db.container, "killed");
    await session.begin(a);
    assert.equal((await session.run(create(id, occurrences(26)))).out, "26");
    await terminate(session);
    await session.end();
    same(await db.rows(a, id), []);
  });

  // Subject removal
  const removal = (subject) => `select public.remove_subject('${subject}')`;
  await check(
    "a subject removed first cannot be assigned by a waiting edit",
    async () => {
      const subject = await db.subject(a);
      const { id, rows } = await make(4);
      const { state } = await race({
        first: removal(subject),
        second: update(
          id,
          rows.map((row) => change(row, { subject_id: subject })),
        ),
      });
      assert.equal(state, "23503");
      same(await db.rows(a, id), rows);
    },
  );
  await check("a subject removed first makes edits of its events stale", async () => {
    const subject = await db.subject(a);
    const { id, rows } = await make(4, { subject_id: subject });
    const { state } = await race({
      first: removal(subject),
      second: rename(id, rows, "Edit"),
    });
    assert.equal(state, "PT409");
    for (const row of await db.rows(a, id))
      same([row.subject_id, row.title], [null, rows[0].title]);
  });
  await check(
    "a series edited first: the subject removal waits, then clears it",
    async () => {
      const subject = await db.subject(a);
      const { id, rows } = await make(4);
      const { state, err } = await race({
        first: update(
          id,
          rows.map((row) => change(row, { subject_id: subject })),
        ),
        second: removal(subject),
      });
      assert.ok(!state, err);
      for (const row of await db.rows(a, id))
        same([row.subject_id, row.revision], [null, 3]);
    },
  );
  await check("a new series with a subject being removed is refused", async () => {
    const subject = await db.subject(a);
    const id = randomUUID();
    const { state } = await race({
      first: removal(subject),
      second: create(id, occurrences(5, { subject_id: subject })),
    });
    assert.equal(state, "23503");
    same(await db.rows(a, id), []);
  });

  // Lock order and accounts
  await check(
    "a series edit waits for the profile before it locks any event",
    async () => {
      const { id, rows } = await make(4);
      const holder = new Session(db.container, "holder");
      const editor = new Session(db.container, "editor");
      try {
        await holder.begin();
        await editor.begin(a);
        await holder.run(
          `select 1 from public.profiles where user_id = '${a}' for update`,
        );
        const pending = editor.run(rename(id, rows, "Edit"));
        same(await db.blockers(editor.pid), [holder.pid]);
        // Another session can still lock every event at once.
        const free = `select count(*) from (select 1 from public.planner_events
        where series_id = '${id}' for update nowait) q`;
        assert.equal(await db.ok(`begin; ${free}; rollback`), "4");
        await holder.run("commit");
        assert.ok(!(await pending).state);
        await editor.run("commit");
      } finally {
        await Promise.all([holder.end(), editor.end()]);
      }
    },
  );
  await check("an account deactivated first refuses the waiting edit", async () => {
    const c = await db.account();
    const { id, rows } = await make(3, {}, c);
    const { state } = await race({
      first: `update public.profiles set deletion_requested_at = now() where user_id = '${c}'`,
      second: rename(id, rows, "Late"),
      firstAs: null,
      secondAs: c,
    });
    assert.equal(state, "42501");
    same(await db.rows(c, id), rows);
    await db.drop(c);
  });
  await check(
    "an account deletion waits for the edit, then removes everything",
    async () => {
      const c = await db.account();
      const { id, rows } = await make(3, {}, c);
      const { state, err } = await race({
        first: rename(id, rows, "Last"),
        second: `delete from auth.users where id = '${c}'`,
        firstAs: c,
        secondAs: null,
      });
      assert.ok(!state, err);
      same(await db.rows(c), []);
    },
  );
  await check("another account's edit never waits", async () => {
    const mine = await make(3);
    const theirs = await make(3, {}, b);
    const { state, err } = await race({
      first: rename(mine.id, mine.rows, "A"),
      second: rename(theirs.id, theirs.rows, "B"),
      secondAs: b,
      waits: false,
    });
    assert.ok(!state, err);
    same(titles(await db.rows(b, theirs.id)), ["B", "B", "B"]);
  });
  await check("8 sessions, 160 batches: no deadlock and no partial batch", async () => {
    const { id } = await make(12);
    const outcomes = { saved: 0 };
    const workers = Array.from(
      { length: 8 },
      (_, i) => new Session(db.container, `w${i}`),
    );
    const work = async (session, worker) => {
      for (let round = 0; round < 20; round++) {
        const read = `select json_agg(e order by series_index) from public.planner_events e
          where series_id = '${id}'`;
        const rows = JSON.parse(
          (await session.run(`begin; ${as(a)} ${read}; commit`)).out,
        );
        // Two thirds of the events, in opposite orders for odd and even sessions.
        const part = rows.filter((_, index) => (index + worker + round) % 3);
        if (worker % 2) part.reverse();
        const { state } = await session.run(
          tx(a, rename(id, part, `w${worker}-${round}`)),
        );
        const outcome = state ?? "saved";
        outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      }
    };
    await Promise.all(workers.map(work));
    await Promise.all(workers.map((session) => session.end()));
    results.log(`      outcomes: ${JSON.stringify(outcomes)}`);
    same(Object.keys(outcomes).sort(), ["PT409", "saved"]);
    same(outcomes.saved + outcomes.PT409, 160);
    const revisions = (await db.rows(a, id)).map((row) => row.revision - 1);
    same(
      revisions.reduce((sum, value) => sum + value, 0),
      outcomes.saved * 8,
    );
  });
  await db.drop(a, b);
}
