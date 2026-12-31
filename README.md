# GEDA Release Order - Pendency – Baroda O&M Circle

Prepared by A H Mandanka, JE Tech-II, Baroda O&M Circle.

Web app for solar rooftop Release Orders. Data is stored on Supabase. The site is hosted free on GitHub Pages.

- **Field offices** open the link with no login. They see the **Pending Release** list, enter the meter installation date or a reason, and click Save. They can also download the Pendency Excel and use the GEDA charges calculator.
- **Admin** clicks **Admin login**. After login, the admin gets Dashboard, Release Order (Word RO), Pending, Charges and Settings: import, full Master download and rates.

## Files

| File | What it is |
|---|---|
| `index.html`, `app.css`, `js/` | The app |
| `config.js` | Your Supabase URL and anon key (edit this) |
| `templates/` | RO Word templates for the DRES Regulation 2026 letter |
| `lib/` | Supabase, SheetJS and JSZip libraries (kept here so no CDN is needed) |
| `supabase/schema.sql` | Database tables, security rules and field-office functions |

## Setup (about 20 minutes, once)

### 1. Create the Supabase project
1. Go to https://supabase.com, sign up and click **New project**. The Free plan is enough. Choose region **Mumbai (ap-south-1)**.
2. When it is ready, open **SQL Editor › New query**. Paste the whole of `supabase/schema.sql` and click **Run**.
3. Open **Authentication › Users › Add user › Create new user**. Enter your e-mail and a strong password. Tick *Auto confirm user*.
4. Back in **SQL Editor**, run this line with your own e-mail:
   ```sql
   insert into public.admins (email) values ('your.email@example.com');
   ```
   Only e-mails in this table can work as admin. Repeat the same line for any other admin.
5. Recommended: open **Authentication › Sign In / Providers** and turn **off** "Allow new users to sign up".

### 2. Put the keys in `config.js`
Open **Project Settings › API** (or **API Keys**). Copy:
- **Project URL** into `SUPABASE_URL`
- **anon / public** key into `SUPABASE_ANON_KEY`

Never use the `service_role` / secret key in this file.

### 3. Publish on GitHub Pages
1. On GitHub, click **New repository**, e.g. `geda-ro-tool`. Choose Public; GitHub Pages on the free plan needs a public repository.
2. Click **Add file › Upload files**. Drag in everything from this folder, including `lib`, `js` and `supabase`, then click **Commit**.
3. Open **Settings › Pages**. Under **Source**, choose *Deploy from a branch*, then `main` and `/ (root)`. Click **Save**.
4. After a minute the site is at `https://<your-user>.github.io/geda-ro-tool/`.

Share that link with the field offices. For yourself, `…/geda-ro-tool/#admin` opens the login box directly.

### 4. Move your existing data (admin, once)
Log in as admin and open **Settings › Import Master File from Excel**. Choose *Master File for GEDA Applications.xlsx*. This uploads the Master, GEDA FORMAT and SDN Code sheets.

## Daily use
- **New portal download:** Settings › Update portal data.
- **New RO:** Release Order › type the application number › fill in › **Save & download RO**.
- **Wrong LT / HT type:** fetch the application, change **Connection** at the top of the form to LT or HT, fill in the fields that type needs and click **Save**. It moves to the right pendency list.
- **Incomplete Files (admin only):** for files whose RO cannot be issued yet.
  1. Fetch the application, fill in what is available, write the reason and click **Save**. Partial entries are saved; whatever is still pending is marked in red.
  2. These files are not counted in Pending Release, HT Solar Pendency, the Dashboard or the full Master download, and field offices cannot see them. Use **Download Incomplete Files Excel** for a list.
  3. When all issues are cleared, click **Transfer to Release Order**. The file opens in Release Order (or HT Connection) with today's date. It is issued, and enters pendency, only when you save it there.
- **Full backup in Excel:** Settings › **Download full Master file**. It has the Master, GEDA FORMAT, Pendency and SDN Code sheets.
- **Rename scanned ROs:** Rename Scans › **Open scanned folder** (Chrome or Edge on a PC) › click a PDF to preview › type the GEDA Application No. › press Enter or click the result. The file is renamed in the same folder to `App No_Consumer No_Consumer Name_Sub Division.pdf` (slashes in the App No. become dashes) and the next file opens. If that name already exists, `_2` is added. **Undo last rename** puts the old name back.
- **Who changed what:** Dashboard › Recent updates. Every field entry is logged with the name entered.

## Database updates
Run these once in Supabase › **SQL Editor › New query** (paste the whole file, click **Run**):
- `supabase/2026-12-24 RO entry time-stamp.sql` – adds the **RO entered on** time-stamp to Pending Release. ROs entered from 24.12.2026 get it automatically; ROs entered earlier through the app get it from the activity log; ROs moved in from the old Excel show "–".

## RO letter format – GERC DRES Regulation 2026
From the GERC Grid Interactive Distributed Renewable Energy Sources (DRES) Regulation 2026 (Notification No. 11 of 2026, dt. 30.10.2026), new ROs use the revised letter in `templates/`:
- `RO New - DRES 2026.docx` and `RO Additional Load - DRES 2026.docx`.
- ROs dated **on or after** the date in Settings › *DRES Regulation 2026 letter for ROs dated on/after* (default 05.12.2026) get the new letter. ROs dated earlier keep the old letter, so re-downloading an old RO gives the same copy as before.
- In the RO screen, **Letter format** can be set to *DRES Regulation 2026* or *Old – RE Policy 2025* for a single RO.
- The GEDA registration date comes from the portal **TimeStamp** column (`{geda_reg_date}`); the agreement date is the Agreement date entered in the RO (`{agreement_date}`).
- To change the wording, edit the .docx in `templates/` and upload it again to GitHub, or upload your own copy in Settings › DRES Regulation 2026 templates (that copy is kept in that browser only).

## Security notes
- The field link has no password, as chosen. Field users cannot read or change the tables directly. They can only:
  - see the pending list (`pending_list`), and
  - add a meter date or reason to a row that is still *Pending* (`field_update`).
- Released or cancelled rows cannot be touched from the field link.
- Portal data (mobile numbers, e-mails) is visible only to admins.
- On the Free plan, Supabase pauses a project after about a week with no use. Opening the site regularly keeps it active. If it pauses, click **Restore** in the Supabase dashboard.
