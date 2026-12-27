// Limits, payloads, all-or-nothing writes, exceptions, permissions, duplicates,
// and where the database's guarantees end.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { change, create, occurrences, remove, target, tx, update } from "./database.mjs";

const same = assert.deepEqual;
const without = (object, key) =>
  Object.fromEntries(Object.entries(object).filter(([name]) => name !== key));
const hour = "interval '1 hour'";
/** A direct insert into the table, as the API allows, with extra columns. */
const insert = (columns) => {
  const all = {
    title: "'Direct'",
    starts_at: "now()",
    ends_at: `now() + ${hour}`,
    ...columns,
  };
  return `insert into public.planner_events(${Object.keys(all)}) values (${Object.values(all)})`;
};
const member = (id, index, more) => ({
  series_id: `'${id}'`,
  series_index: index,
  series_starts_at: "now()",
  series_ends_at: `now() + ${hour}`,
  ...more,
});
/** The exact edit statement the M6 application sends. */
const singleEdit = (row, set) =>
  `update public.planner_events set ${set} where id = '${row.id}'
   and owner_id = '${row.owner_id}' and revision = ${row.revision} returning id`;

export async function rules(db, results) {
  const check = (name, test) => results.check(name, test);
  const a = await db.account();
  const b = await db.account();
  const subjectA = await db.subject(a);
  const subjectB = await db.subject(b);
  const good = occurrences(3);

  // Limits and shape
  for (const count of [2, 26])
    await check(`${count} events are saved in order, none an exception`, async () => {
      const rows = await db.rows(a, await db.series(a, count));
      same(
        rows.map((row) => row.series_index),
        Array.from({ length: count }, (_, index) => index + 1),
      );
      for (const row of rows) {
        same([row.starts_at, row.ends_at], [row.series_starts_at, row.series_ends_at]);
        same([row.revision, row.is_time_exception], [1, false]);
      }
    });
  for (const count of [0, 1, 27])
    await check(`${count} events are refused`, () =>
      db.fails(tx(a, create(randomUUID(), occurrences(count))), "22023"),
    );

  // Malformed payloads
  const second = (alter) => good.map((item, index) => (index === 1 ? alter(item) : item));
  const badCreations = {
    "an object": {},
    "a string": "x",
    "JSON null": null,
    "a null item": second(() => null),
    "an array item": second(() => []),
    "a missing description": second((item) => without(item, "description")),
    "an unknown key": second((item) => ({ ...item, owner_id: b })),
    "a renamed key": second((item) => ({ ...without(item, "title"), name: "x" })),
    "a number as title": second((item) => ({ ...item, title: 5 })),
    "a null title": second((item) => ({ ...item, title: null })),
    "a time without an offset": second((item) => ({
      ...item,
      starts_at: "2027-01-11T09:00",
    })),
    "the word now": second((item) => ({ ...item, starts_at: "now" })),
    infinity: second((item) => ({ ...item, ends_at: "infinity" })),
    "a null time": second((item) => ({ ...item, ends_at: null })),
  };
  for (const [name, payload] of Object.entries(badCreations))
    await check(`create refuses ${name}`, () =>
      db.fails(tx(a, create(randomUUID(), payload)), "22023"),
    );
  await check("create refuses null arguments", async () => {
    await db.fails(tx(a, create(null, good)), "22023");
    await db.fails(
      tx(a, `select public.create_planner_series('${randomUUID()}', null)`),
      "22023",
    );
  });
  await check(
    "create refuses impossible values in the last event, saving none",
    async () => {
      const before = await db.rows(a);
      for (const [more, state] of [
        [{ kind: "exam" }, "23514"],
        [{ title: " x" }, "23514"],
        [{ ends_at: good[2].starts_at }, "23514"],
        [{ starts_at: "2027-02-30T01:00:00Z" }, "22008"],
        [{ subject_id: "nope" }, "22P02"],
        [{ subject_id: subjectB }, "23503"],
      ])
        await db.fails(
          tx(a, create(randomUUID(), [good[0], good[1], { ...good[2], ...more }])),
          state,
        );
      same(await db.rows(a), before);
    },
  );

  const steady = await db.series(a, 4);
  const badUpdates = {
    "an empty list": () => [],
    "an object": () => ({}),
    "27 events": ([row]) =>
      Array.from({ length: 27 }, () => ({ ...row, id: randomUUID() })),
    "a missing description": ([row]) => [without(row, "description")],
    "an unknown key": ([row]) => [{ ...row, series_index: 1 }],
    "a text revision": ([row]) => [{ ...row, revision: "1" }],
    "a null revision": ([row]) => [{ ...row, revision: null }],
    "a slot without an offset": ([row]) => [
      { ...row, series_starts_at: "2027-01-11T09:00" },
    ],
    "the same event twice": ([row]) => [row, row],
    "the same event twice, written differently": ([row]) => [
      row,
      { ...row, id: `{${row.id.toUpperCase()}}`, title: "Other" },
    ],
  };
  for (const [name, payload] of Object.entries(badUpdates))
    await check(`update refuses ${name}`, async () => {
      const rows = await db.rows(a, steady);
      const items = payload(rows.map((row) => change(row)));
      await db.fails(tx(a, update(steady, items)), "22023");
      same(await db.rows(a, steady), rows);
    });
  await check("update refuses a fractional revision and an invalid id", async () => {
    const [row] = await db.rows(a, steady);
    for (const more of [{ revision: 1.5 }, { id: "x" }])
      await db.fails(tx(a, update(steady, [change(row, more)])), "22P02");
  });
  const badRemovals = {
    "an empty list": () => [],
    "an object": () => ({}),
    "a null item": () => [null],
    "a missing revision": ([row]) => [{ id: row.id }],
    "an unknown key": ([row]) => [{ ...row, title: "x" }],
    "the same event twice": ([row]) => [row, row],
    "the same event with two revisions": ([row]) => [row, { ...row, revision: 2 }],
    "27 events": () =>
      Array.from({ length: 27 }, () => ({ id: randomUUID(), revision: 1 })),
  };
  for (const [name, payload] of Object.entries(badRemovals))
    await check(`remove refuses ${name}`, async () => {
      const rows = await db.rows(a, steady);
      await db.fails(tx(a, remove(steady, payload(rows.map(target)))), "22023");
      same(await db.rows(a, steady), rows);
    });

  // All or nothing
  const wholeUpdate = {
    "a stale revision": [{ revision: 9 }, "PT409"],
    "an invalid title": [{ title: "" }, "23514"],
    "another account's subject": [{ subject_id: subjectB }, "23503"],
  };
  for (const [name, [more, state]] of Object.entries(wholeUpdate))
    await check(`${name} on the last event refuses the whole update`, async () => {
      const id = await db.series(a, 5);
      const rows = await db.rows(a, id);
      const items = rows.map((row, index) =>
        change(row, { title: "New", ...(index === 4 ? more : {}) }),
      );
      await db.fails(tx(a, update(id, items)), state);
      same(await db.rows(a, id), rows);
    });
  await check("a stale revision refuses the whole removal", async () => {
    const id = await db.series(a, 5);
    const rows = await db.rows(a, id);
    const items = rows.map((row, i) => ({ id: row.id, revision: i === 4 ? 2 : 1 }));
    await db.fails(tx(a, remove(id, items)), "PT409");
    same(await db.rows(a, id), rows);
  });
  /** Runs the three writes while a trigger interferes with place 13 of 26. */
  const interfere = async (body, states) => {
    const id = await db.series(a, 26);
    const before = await db.rows(a);
    const rows = await db.rows(a, id);
    await db.ok(`create function public.test_interfere() returns trigger language plpgsql as $$
      begin
        if coalesce(new.series_index, old.series_index) = 13 then ${body} end if;
        return coalesce(new, old);
      end $$;
      create trigger zz_test_interfere before insert or update or delete on public.planner_events
        for each row execute function public.test_interfere();`);
    try {
      const renamed = rows.map((row) => change(row, { title: "New" }));
      await db.fails(tx(a, create(randomUUID(), occurrences(26))), states[0]);
      await db.fails(tx(a, update(id, renamed)), states[1]);
      await db.fails(tx(a, remove(id, rows.map(target))), states[1]);
    } finally {
      await db.ok(`drop trigger zz_test_interfere on public.planner_events;
        drop function public.test_interfere();`);
    }
    same(await db.rows(a), before);
  };
  await check("an error at event 13 of 26 undoes create, update and removal", () =>
    interfere("raise exception 'injected' using errcode = 'XX001';", ["XX001", "XX001"]),
  );
  await check(
    "a trigger that silently skips event 13 cannot leave part of a series",
    () => interfere("return null;", ["P0001", "PT409"]),
  );
  await check("an update changes every listed event once and no other", async () => {
    const id = await db.series(a, 5);
    const rows = await db.rows(a, id);
    const others = await db.rows(a, steady);
    const later = rows.slice(2).map((row) => change(row, { title: "Later" }));
    assert.equal(await db.ok(tx(a, update(id, later))), "3");
    const after = await db.rows(a, id);
    same(after.slice(0, 2), rows.slice(0, 2));
    for (const row of after.slice(2)) same([row.title, row.revision], ["Later", 2]);
    same(await db.rows(a, steady), others);
  });
  await check("a removal leaves the earlier events and their places", async () => {
    const id = await db.series(a, 5);
    const rows = await db.rows(a, id);
    assert.equal(await db.ok(tx(a, remove(id, rows.slice(2).map(target)))), "3");
    same(await db.rows(a, id), rows.slice(0, 2));
  });

  // Exceptions
  const day = "interval '1 day'";
  await check(
    "the M6 edit marks a moved event; moving it back clears the mark",
    async () => {
      const id = await db.series(a, 3);
      for (const [sign, marked, revision] of [
        ["+", true, 2],
        ["-", false, 3],
      ]) {
        const row = (await db.rows(a, id))[1];
        const set = `starts_at = starts_at ${sign} ${day}, ends_at = ends_at ${sign} ${day}`;
        await db.ok(tx(a, singleEdit(row, set)));
        const after = (await db.rows(a, id))[1];
        same([after.is_time_exception, after.revision], [marked, revision]);
      }
    },
  );
  await check("a new length marks an exception; a new title does not", async () => {
    const id = await db.series(a, 2);
    const [first, last] = await db.rows(a, id);
    await db.ok(tx(a, singleEdit(first, `ends_at = ends_at + ${hour}`)));
    await db.ok(tx(a, singleEdit(last, "title = 'Renamed'")));
    same(
      (await db.rows(a, id)).map((row) => row.is_time_exception),
      [true, false],
    );
  });
  await check(
    "a new slot alone advances the revision, so older copies are refused",
    async () => {
      const id = await db.series(a, 2);
      const [row] = await db.rows(a, id);
      const slot = {
        series_starts_at: "2027-01-05T01:00:00Z",
        series_ends_at: "2027-01-05T03:00:00Z",
      };
      await db.ok(tx(a, update(id, [change(row, slot)])));
      const [after] = await db.rows(a, id);
      same([after.revision, after.is_time_exception], [2, true]);
      await db.fails(tx(a, update(id, [change(row, { title: "Old copy" })])), "PT409");
    },
  );
  await check("an unchanged event in an update keeps its revision", async () => {
    const id = await db.series(a, 2);
    const rows = await db.rows(a, id);
    await db.ok(
      tx(
        a,
        update(
          id,
          rows.map((row) => change(row)),
        ),
      ),
    );
    same(await db.rows(a, id), rows);
  });
  await check("an ordinary event has no series and is never an exception", async () => {
    await db.ok(tx(a, insert({ title: "'Single'" })));
    const single = async () => (await db.rows(a)).find((row) => row.title === "Single");
    const row = await single();
    same([row.series_id, row.series_index, row.series_starts_at], [null, null, null]);
    await db.ok(tx(a, singleEdit(row, `starts_at = starts_at - ${hour}`)));
    same((await single()).is_time_exception, false);
  });

  // Guarantees that hold even for a signed-in student writing directly to the table
  const direct = await db.series(a, 26);
  const [own] = await db.rows(a, direct);
  await check("ENFORCED: at most 26 places, each used once", async () => {
    for (const index of [0, 27])
      await db.fails(tx(a, insert(member(direct, index))), "23514");
    await db.fails(tx(a, insert(member(direct, 2))), "23505");
  });
  await check("ENFORCED: series fields are complete or absent", async () => {
    const whole = member(randomUUID(), 1);
    for (const key of Object.keys(whole))
      await db.fails(tx(a, insert(without(whole, key))), "23514", "23502");
    await db.fails(tx(a, singleEdit(own, "series_starts_at = null")), "23514", "23502");
  });
  await check(
    "ENFORCED: a regular slot is finite, forward and at most 168 hours",
    async () => {
      for (const [start, end] of [
        ["now()", "now()"],
        ["now()", `now() - ${hour}`],
        ["now()", "'infinity'"],
        ["'-infinity'", "now()"],
        ["now()", "now() + interval '169 hours'"],
      ]) {
        const slot = { series_starts_at: start, series_ends_at: end };
        await db.fails(tx(a, insert(member(randomUUID(), 1, slot))), "23514");
        const set = `series_starts_at = ${start}, series_ends_at = ${end}`;
        await db.fails(tx(a, singleEdit(own, set)), "23514");
      }
    },
  );
  await check("ENFORCED: membership and managed columns never change", async () => {
    for (const set of [
      `series_id = '${randomUUID()}'`,
      "series_id = null",
      "series_index = 9",
      "revision = 9",
      `owner_id = '${b}'`,
      "created_at = now()",
      "id = gen_random_uuid()",
    ])
      await db.fails(tx(a, `update public.planner_events set ${set}`), "42501");
  });
  await check("ENFORCED: nobody can write the exception mark", async () => {
    await db.fails(tx(a, singleEdit(own, "is_time_exception = true")), "42501", "428C9");
    await db.fails(singleEdit(own, "is_time_exception = true"), "428C9");
    await db.fails(tx(a, insert({ is_time_exception: true })), "42501", "428C9");
  });
  await check("ENFORCED: direct writes reach only the student's own events", async () => {
    const theirs = await db.series(b, 3);
    const before = await db.rows(b);
    const slot = `series_starts_at = series_starts_at + ${day}, series_ends_at = series_ends_at + ${day}`;
    for (const statement of [
      `update public.planner_events set ${slot} where series_id = '${theirs}' returning id`,
      `delete from public.planner_events where series_id = '${theirs}' returning id`,
      `select id from public.planner_events where series_id = '${theirs}'`,
    ])
      assert.equal(await db.ok(tx(a, statement)), "");
    await db.fails(tx(a, insert({ ...member(theirs, 4), owner_id: `'${b}'` })), "42501");
    // The same series id in another account is a separate series.
    await db.ok(tx(a, insert(member(theirs, 4))));
    same(await db.rows(b), before);
    same((await db.rows(a, theirs)).length, 1);
  });

  // Rules the database leaves to the application, for direct writes
  await check(
    "NOT ENFORCED: weekly spacing, place order and a second event",
    async () => {
      const id = randomUUID();
      await db.ok(tx(a, insert(member(id, 9))));
      const earlier = {
        series_starts_at: "now() - interval '3 days'",
        series_ends_at: `now() - interval '3 days' + ${hour}`,
      };
      await db.ok(tx(a, insert(member(id, 20, earlier))));
      const rows = await db.rows(a, id);
      same(
        rows.map((row) => row.series_index),
        [9, 20],
      );
      assert.ok(rows[0].series_starts_at > rows[1].series_starts_at);
    },
  );
  await check(
    "NOT ENFORCED: a direct slot change on one event, which marks it",
    async () => {
      const id = await db.series(a, 3);
      const rows = await db.rows(a, id);
      const slot = `series_starts_at = series_starts_at + ${hour}, series_ends_at = series_ends_at + ${hour}`;
      await db.ok(tx(a, singleEdit(rows[1], slot)));
      const after = await db.rows(a, id);
      same(
        after.map((row) => [row.is_time_exception, row.revision]),
        [
          [false, 1],
          [true, 2],
          [false, 1],
        ],
      );
      same(after[1].starts_at, rows[1].starts_at);
    },
  );
  await check("NOT ENFORCED: joining an existing series in an empty place", async () => {
    const id = await db.series(a, 2);
    await db.ok(tx(a, insert(member(id, 3))));
    same((await db.rows(a, id)).length, 3);
  });
  await check(
    "NOT ENFORCED: overlaps, uneven spacing in a payload, a revision filter",
    async () => {
      const id = randomUUID();
      await db.ok(tx(a, create(id, [good[0], good[0], good[2]])));
      const rows = await db.rows(a, id);
      same(rows[0].starts_at, rows[1].starts_at);
      const all = `update public.planner_events set title = 'No filter' where series_id = '${id}'`;
      await db.ok(tx(a, all));
      for (const row of await db.rows(a, id)) same(row.title, "No filter");
    },
  );

  // Accounts and permissions
  const seriesA = await db.series(a, 3);
  const seriesB = await db.series(b, 3);
  const both = async () => [await db.rows(a, seriesA), await db.rows(b, seriesB)];
  await check("neither account sees the other's events", async () => {
    for (const [me, other] of [
      [a, b],
      [b, a],
    ])
      assert.equal(
        await db.ok(
          tx(
            me,
            `select count(*) from public.planner_events where owner_id = '${other}'`,
          ),
        ),
        "0",
      );
  });
  await check(
    "another account's series, alone or mixed in, cannot be changed",
    async () => {
      const before = await both();
      const [mine, theirs] = before;
      for (const id of [seriesA, seriesB])
        for (const rows of [theirs, [...mine, theirs[0]]]) {
          const renamed = rows.map((row) => change(row, { title: "Taken" }));
          await db.fails(tx(a, update(id, renamed)), "PT409");
          await db.fails(tx(a, remove(id, rows.map(target))), "PT409");
        }
      same(await both(), before);
    },
  );
  await check("a list mixing two series of one account changes neither", async () => {
    const mine = await db.rows(a, seriesA);
    const other = await db.rows(a, steady);
    const rows = [...mine, other[0]];
    const renamed = rows.map((row) => change(row, { title: "Mixed" }));
    await db.fails(tx(a, update(seriesA, renamed)), "PT409");
    await db.fails(tx(a, remove(seriesA, rows.map(target))), "PT409");
    same([await db.rows(a, seriesA), await db.rows(a, steady)], [mine, other]);
  });
  await check("the same series id in two accounts stays separate", async () => {
    const before = await db.rows(b, seriesB);
    assert.equal(await db.ok(tx(a, create(seriesB, occurrences(2)))), "2");
    same(await db.rows(b, seriesB), before);
  });
  await check(
    "anon, service_role and a caller without an identity are refused",
    async () => {
      const rows = await db.rows(a, seriesA);
      const calls = [
        create(randomUUID(), good),
        update(
          seriesA,
          rows.map((row) => change(row)),
        ),
        remove(seriesA, rows.map(target)),
      ];
      for (const role of ["anon", "service_role"])
        for (const call of calls)
          await db.fails(
            `begin; set local role ${role}; set local request.jwt.claim.sub = '${a}'; ${call}; commit`,
            "42501",
          );
      for (const call of calls)
        await db.fails(`begin; set local role authenticated; ${call}; commit`, "42501");
      await db.fails(
        "begin; set local role anon; select series_id from public.planner_events; commit",
        "42501",
      );
    },
  );
  await check("the exact effective privileges of every API role", async () => {
    const columns =
      await db.ok(`select r || ':' || x || ':' || string_agg(a.attname, ' ' order by a.attname)
      from pg_attribute a
      cross join unnest(array['anon', 'authenticated', 'service_role']) r
      cross join unnest(array['INSERT', 'SELECT', 'UPDATE']) x
      where a.attrelid = 'public.planner_events'::regclass and a.attnum > 0 and not a.attisdropped
        and has_column_privilege(r, 'public.planner_events', a.attname, x)
      group by r, x order by r, x`);
    same(columns.split("\n"), [
      "authenticated:INSERT:description ends_at kind series_ends_at series_id series_index series_starts_at starts_at subject_id title",
      "authenticated:SELECT:created_at description ends_at id is_time_exception kind owner_id revision series_ends_at series_id series_index series_starts_at starts_at subject_id title updated_at",
      "authenticated:UPDATE:description ends_at kind series_ends_at series_starts_at starts_at subject_id title",
    ]);
    const functions =
      await db.ok(`select p.proname || ':' || p.prosecdef || ':' || p.proconfig[1]
        || ':' || string_agg(r, ' ' order by r)
      from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role', 'public']) r
      where p.proname like '%\\_planner\\_series'
        and has_function_privilege(r, p.oid, 'execute')
      group by p.oid, p.proname, p.prosecdef, p.proconfig order by p.proname`);
    same(
      functions.split("\n"),
      ["create", "remove", "update"].map(
        (verb) => `${verb}_planner_series:false:search_path="":authenticated`,
      ),
    );
    assert.equal(
      await db.ok(`select c.relrowsecurity || ':' || string_agg(p.polname, ',')
        from pg_class c join pg_policy p on p.polrelid = c.oid
        where c.oid = 'public.planner_events'::regclass group by c.relrowsecurity`),
      "true:own_active_planner_events",
    );
  });
  await check("a deactivated account cannot create, update or remove", async () => {
    const c = await db.account();
    const id = await db.series(c, 2);
    const rows = await db.rows(c, id);
    await db.ok(
      `update public.profiles set deletion_requested_at = now() where user_id = '${c}'`,
    );
    for (const call of [
      create(randomUUID(), good),
      update(
        id,
        rows.map((row) => change(row, { title: "Late" })),
      ),
      remove(id, rows.map(target)),
    ])
      await db.fails(tx(c, call), "42501");
    same(await db.rows(c), rows);
    await db.drop(c);
  });

  // Duplicates, subjects and account deletion
  await check("a repeated submission is refused, whatever its payload", async () => {
    const id = randomUUID();
    await db.ok(tx(a, create(id, good)));
    const rows = await db.rows(a, id);
    for (const payload of [
      good,
      occurrences(3, { title: "Changed" }),
      occurrences(2),
      occurrences(26),
    ])
      await db.fails(tx(a, create(id, payload)), "23505");
    same(await db.rows(a, id), rows);
  });
  await check("a repeat cannot fill the places of removed events", async () => {
    const id = await db.series(a, 5);
    const rows = await db.rows(a, id);
    await db.ok(tx(a, remove(id, rows.slice(0, 3).map(target))));
    for (const count of [2, 3, 5])
      await db.fails(tx(a, create(id, occurrences(count))), "23505");
    same(await db.rows(a, id), rows.slice(3));
  });
  await check(
    "ACCEPTED DEBT: a repeat after every event was removed saves again",
    async () => {
      const id = await db.series(a, 3);
      await db.ok(tx(a, remove(id, (await db.rows(a, id)).map(target))));
      assert.equal(await db.ok(tx(a, create(id, good))), "3");
    },
  );
  await check("removing a subject clears it and keeps every event and slot", async () => {
    const subject = await db.subject(a);
    const id = await db.series(a, 26, { subject_id: subject });
    const rows = await db.rows(a, id);
    await db.ok(tx(a, `select public.remove_subject('${subject}')`));
    const plain = (row) => ({ ...row, subject_id: null, revision: 2, updated_at: null });
    same(
      (await db.rows(a, id)).map((row) => ({ ...row, updated_at: null })),
      rows.map(plain),
    );
  });
  await check("deleting an account removes its series and nothing else", async () => {
    const c = await db.account();
    await db.series(c, 26);
    const others = [await db.rows(a), await db.rows(b)];
    await db.drop(c);
    same(await db.rows(c), []);
    same([await db.rows(a), await db.rows(b)], others);
  });
  await check("an own subject can be set on a whole series", async () => {
    const rows = await db.rows(a, steady);
    const items = rows.map((row) => change(row, { subject_id: subjectA }));
    assert.equal(await db.ok(tx(a, update(steady, items))), "4");
  });
  await db.drop(a, b);
}
