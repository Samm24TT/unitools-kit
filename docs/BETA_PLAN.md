# Private beta plan (M7B)

**Proposed. The product owner has not approved this plan yet, and no student may be invited until [M6 closes](DEPLOYMENT.md#3-before-the-first-invitation).**

The beta should show whether AnyWeek helps INTI students plan a real university week, and find the problems that fictional data cannot.

## Who and when

- 5 to 10 INTI students aged 18 or over, by invitation only.
- Four weeks, starting in a teaching week, because an empty timetable tells us little.
- The operator invites one or two students first. The others follow after a week if nothing in the "stop" row below happened.
- Try to include at least one iPhone, one Android phone and one browser other than Chrome. No test on any of them is recorded yet.

## What students are asked to do

Students use AnyWeek for their own week. They need no script, but these steps cover the core workflows:

1. Accept the invitation and choose a password.
2. Add the week's classes, at least one of them as a weekly event.
3. Add subjects, and at least three tasks with deadlines.
4. On a phone, open the dashboard before a class and look at "Next class".
5. Complete a task, and change or remove one event of a weekly series.
6. After the first Monday, open last week's report.

## When we ask, and what

Questions go out by email and take a few minutes. Every answer is optional.

| When | Questions |
| --- | --- |
| Day 3 | Did the invitation arrive, and was it in spam? Which device and browser do you use? Was anything confusing or broken when you added your classes? |
| End of week 1 | On how many days did you open AnyWeek? What did you use it for? What did you still do somewhere else, and why? |
| End of week 2 | Did the weekly report match your week? Did it change anything you did? What is missing or annoying? |
| End of week 4 | Would you keep using it? What would you miss most? What one change would help most? Did anything about your data or privacy worry you? |

## How feedback is handled

- Students use **Send feedback** in the application, or reply to the email. The beta adds no survey service, analytics or tracking, because the privacy notice names every company that receives data.
- Usage is known only from what students say. The database is opened to fix a problem or answer a request, never to measure use.
- Students are asked not to send screenshots with other people's details.
- The operator keeps notes without names, such as "Student 3, Android, Firefox". Public GitHub issues describe the problem only, never the student or their words.
- Feedback emails follow the mailbox rule: deleted each month once they are dealt with and more than 30 days old.
- The draft notice says that messages are used to answer students. Using them to improve AnyWeek must be added to the notice first, so this is part of the privacy review.

## How problems are sorted

| Level | Example | Action |
| --- | --- | --- |
| Stop | A student sees someone else's data, data is lost, or nobody can sign in | Stop inviting, take the application offline if needed, and tell the students. If personal data is involved, follow the operator’s breach response plan |
| Fix during the beta | A core workflow fails, or a time or a report figure is wrong | Reproduce it with fictional data, fix it with a regression test, and deploy after review and approval |
| Later | Wording, ideas and new features | Add it to the list for the review at the end |

The operator answers every message within three days. Privacy requests keep their own limits: 7 days for a deletion, 21 days for a copy or a correction.

## How we judge it

The proposed goals are small, because the group is small:

- at least five students joined, and at least four say they used it in two different weeks;
- each step above was done by at least three students;
- no "stop" problem is open, and every "fix during the beta" problem is fixed or accepted by the owner;
- at least half of the students would keep using it.

At the end, the owner decides whether to continue, change or stop. Students are told a week before anything ends, and can have their account deleted at any time.

## For the owner to decide

1. Is four weeks right, and in which teaching week should it start?
2. Is a reply within three days realistic?
3. Are the four goals the right ones?
