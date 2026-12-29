import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand/brand";
import { ThemeSelector } from "@/components/theme/theme-selector";
import {
  backupRetentionDays,
  copyDays,
  dataCopyHref,
  deletionDays,
  deletionHref,
  emailRetentionDays,
  operator,
  privacyUpdated,
  product,
  securityLogHours,
} from "@/lib/product";

export const metadata: Metadata = {
  title: "Privacy notice",
  description: `What ${product.name} stores, why, and how to have it deleted.`,
  alternates: { canonical: "/privacy" },
};

const link = "underline underline-offset-4";

const ContactLink = () => (
  <a className={link} href={`mailto:${operator.contactEmail}`}>
    {operator.contactEmail}
  </a>
);

/**
 * Describes what the application actually stores. Keep it in step with the
 * code, and both languages in step with each other.
 */
export default function Privacy() {
  return (
    <div className="site-shell mx-auto flex min-h-dvh flex-col">
      <header className="site-header flex items-center justify-between gap-4">
        <Link href="/" className="rounded-sm text-lg">
          <Brand />
        </Link>
        <ThemeSelector />
      </header>
      <main className="prose">
        <h1>Privacy notice</h1>
        <p>
          <a className={link} href="#notis-privasi" lang="ms">
            Baca dalam Bahasa Malaysia
          </a>
        </p>
        <English />
        <Malay />
        <p>
          <Link className={link} href="/">
            Back to {product.name}
          </Link>
        </p>
      </main>
    </div>
  );
}

function English() {
  return (
    <section>
      <p>
        {product.name} is a free hobby project for a small group of invited students aged
        18 or over. It is run by {operator.name}, who is responsible for your data. Last
        updated {privacyUpdated.en}.
      </p>

      <h2>What we store and why</h2>
      <ul>
        <li>
          Your email address, to invite you, sign you in, reset your password and contact
          you about {product.name}. Your password is stored only in hashed form.
        </li>
        <li>
          Your confirmation that you are 18 or over and agree to this notice. We never ask
          for your date of birth or identity card.
        </li>
        <li>
          What you add: tasks, subjects and planner events. We also keep a history of
          changes to your tasks, and the weekly reports made from it.
        </li>
        <li>
          Your settings: your timezone and whether you want weekly report emails, which
          are not sent during the beta.
        </li>
        <li>
          Sign-in records, such as the time and technical details of the request, to keep
          accounts secure.
        </li>
        <li>
          Messages and feedback you send us, to answer you and improve {product.name}.
        </li>
      </ul>
      <p>
        This data comes from you and from your use of {product.name}. We use it only for
        these purposes. We do not sell it, show advertising or use analytics trackers.
      </p>
      <p>
        You need an email address, a password and the confirmation to have an account.
        Everything else is your choice. Please do not add sensitive information, such as
        health details or other people&apos;s personal data.
      </p>
      <p>
        Cookies keep you signed in. Your browser also remembers your theme, the sidebar
        and whether you closed the getting-started list.
      </p>

      <h2>Who can see it</h2>
      <p>
        Other students cannot see your data. {operator.name} can open the database, but
        only to fix a problem or answer your request. These services handle data for us,
        also outside Malaysia, including in Singapore and the United States:
      </p>
      <ul>
        <li>
          Supabase stores accounts and app data in {operator.dataRegion}, and keeps
          sign-in records.
        </li>
        <li>
          {operator.host} runs the website and receives details of each visit, such as
          your IP address and browser.
        </li>
        <li>
          {operator.emailProvider} sends invitation and password reset emails, and holds
          any email you send us.
        </li>
        <li>
          Google Drive holds a copy of our backups. We encrypt them first, and Google does
          not have the passphrase.
        </li>
      </ul>

      <h2 id="deletion">Your choices</h2>
      <p>
        You can view, edit and remove your tasks, subjects and events in the app. You can
        also email <ContactLink /> from the address you sign in with, to:
      </p>
      <ul>
        <li>
          <a className={link} href={dataCopyHref}>
            ask for a copy of your data
          </a>{" "}
          or a correction, which we answer within {copyDays} days;
        </li>
        <li>
          <a className={link} href={deletionHref}>
            ask us to delete your account
          </a>
          , which we do within {deletionDays} days.
        </li>
      </ul>
      <p>
        We first reply to that address to check that it was you. You can withdraw your
        agreement to this notice at any time. We then delete your account, because{" "}
        {product.name} cannot work without your data. Deletion cannot be undone.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your data while your account exists. Deleting your account deletes your
        sign-in details, settings, tasks, subjects, events, task history and reports. Some
        records follow other rules:
      </p>
      <ul>
        <li>
          <strong>Tasks you remove.</strong> The title and description are cleared at
          once. Dates, priority and status stay until your account is deleted, because
          your reports use them. Finished reports keep subject names.
        </li>
        <li>
          <strong>Encrypted backups.</strong> We keep them for up to {backupRetentionDays}{" "}
          days, on our own computer and in Google Drive. Google can then take up to about
          six months to clear its own systems. If we ever restore a backup, we delete your
          account again.
        </li>
        <li>
          <strong>Emails.</strong> We delete invitation and password reset emails, and
          emails between us, within {emailRetentionDays} days after your account is
          deleted. Messages in a chat app stay in that chat.
        </li>
        <li>
          <strong>Security logs.</strong> Supabase logs sign-ins and account changes with
          your email address. We can see them for about {securityLogHours} hours, but we
          do not know when Supabase deletes them.
        </li>
        <li>
          <strong>Password resets.</strong> If you ever asked for one, a technical record
          can remain after your account is deleted. It holds an internal account number
          and no email address, but it is not fully anonymous.
        </li>
      </ul>

      <h2>Questions and changes</h2>
      <p>
        Email {operator.name} at <ContactLink /> with any question or complaint. If this
        notice changes in a way that affects you, we will tell you first.
      </p>
    </section>
  );
}

function Malay() {
  return (
    <section lang="ms">
      <h2 id="notis-privasi">Notis privasi (Bahasa Malaysia)</h2>
      <p>
        {product.name} ialah projek hobi percuma untuk sekumpulan kecil pelajar jemputan
        yang berumur 18 tahun ke atas. Ia dikendalikan oleh {operator.name}, yang
        bertanggungjawab terhadap data anda. Kali terakhir dikemas kini pada{" "}
        {privacyUpdated.ms}.
      </p>

      <h3>Data yang kami simpan dan sebabnya</h3>
      <ul>
        <li>
          Alamat e-mel anda, untuk menjemput anda, membolehkan anda log masuk, menetapkan
          semula kata laluan dan menghubungi anda tentang {product.name}. Kata laluan anda
          disimpan dalam bentuk cincangan (hash) sahaja.
        </li>
        <li>
          Pengesahan anda bahawa anda berumur 18 tahun ke atas dan bersetuju dengan notis
          ini. Kami tidak akan meminta tarikh lahir atau kad pengenalan anda.
        </li>
        <li>
          Maklumat yang anda tambah: tugasan, subjek dan acara dalam perancang. Kami juga
          menyimpan sejarah perubahan tugasan anda dan laporan mingguan yang dihasilkan
          daripadanya.
        </li>
        <li>
          Tetapan anda: zon waktu dan sama ada anda mahu menerima e-mel laporan mingguan,
          yang tidak dihantar semasa ujian beta.
        </li>
        <li>
          Rekod log masuk, seperti masa dan butiran teknikal permintaan, untuk menjaga
          keselamatan akaun.
        </li>
        <li>
          Mesej dan maklum balas yang anda hantar kepada kami, untuk menjawab anda dan
          menambah baik {product.name}.
        </li>
      </ul>
      <p>
        Data ini diperoleh daripada anda dan daripada penggunaan {product.name} oleh anda.
        Kami menggunakannya hanya untuk tujuan ini. Kami tidak menjualnya, tidak
        memaparkan iklan dan tidak menggunakan penjejak analitik.
      </p>
      <p>
        Alamat e-mel, kata laluan dan pengesahan tersebut diperlukan untuk mempunyai
        akaun. Maklumat lain adalah pilihan anda. Sila jangan tambah maklumat sensitif,
        seperti maklumat kesihatan atau data peribadi orang lain.
      </p>
      <p>
        Kuki memastikan anda kekal log masuk. Pelayar anda juga mengingati tema, bar sisi
        dan sama ada anda telah menutup senarai permulaan.
      </p>

      <h3>Siapa yang boleh melihatnya</h3>
      <p>
        Pelajar lain tidak dapat melihat data anda. {operator.name} boleh membuka
        pangkalan data, tetapi hanya untuk membaiki masalah atau menjawab permintaan anda.
        Perkhidmatan berikut mengendalikan data bagi pihak kami, termasuk di luar
        Malaysia, seperti di Singapura dan Amerika Syarikat:
      </p>
      <ul>
        <li>
          Supabase menyimpan akaun dan data aplikasi di Singapura, serta rekod log masuk.
        </li>
        <li>
          {operator.host} mengendalikan laman web dan menerima butiran setiap lawatan,
          seperti alamat IP dan pelayar anda.
        </li>
        <li>
          {operator.emailProvider} menghantar e-mel jemputan dan penetapan semula kata
          laluan, serta menyimpan sebarang e-mel yang anda hantar kepada kami.
        </li>
        <li>
          Google Drive menyimpan satu salinan sandaran kami. Kami menyulitkannya terlebih
          dahulu, dan Google tidak mempunyai frasa laluannya.
        </li>
      </ul>

      <h3>Pilihan anda</h3>
      <p>
        Anda boleh melihat, menyunting dan membuang tugasan, subjek dan acara anda dalam
        aplikasi. Anda juga boleh menghantar e-mel kepada <ContactLink />, daripada alamat
        yang anda gunakan untuk log masuk, untuk:
      </p>
      <ul>
        <li>
          <a className={link} href={dataCopyHref}>
            meminta salinan data anda
          </a>{" "}
          atau pembetulan, yang akan kami jawab dalam tempoh {copyDays} hari;
        </li>
        <li>
          <a className={link} href={deletionHref}>
            meminta kami memadamkan akaun anda
          </a>
          , yang akan kami lakukan dalam tempoh {deletionDays} hari.
        </li>
      </ul>
      <p>
        Kami akan membalas ke alamat itu terlebih dahulu untuk memastikan permintaan itu
        daripada anda. Anda boleh menarik balik persetujuan anda terhadap notis ini pada
        bila-bila masa. Kami kemudian akan memadamkan akaun anda, kerana {product.name}{" "}
        tidak dapat berfungsi tanpa data anda. Pemadaman tidak boleh dibatalkan.
      </p>

      <h3>Tempoh penyimpanan</h3>
      <p>
        Kami menyimpan data anda selagi akaun anda wujud. Apabila akaun anda dipadamkan,
        butiran log masuk, tetapan, tugasan, subjek, acara, sejarah tugasan dan laporan
        anda turut dipadamkan. Sesetengah rekod mengikut peraturan lain:
      </p>
      <ul>
        <li>
          <strong>Tugasan yang anda buang.</strong> Tajuk dan penerangannya dipadamkan
          serta-merta. Tarikh, keutamaan dan status kekal sehingga akaun anda dipadamkan,
          kerana laporan anda menggunakannya. Laporan yang telah siap mengekalkan nama
          subjek.
        </li>
        <li>
          <strong>Salinan sandaran yang disulitkan.</strong> Kami menyimpannya sehingga{" "}
          {backupRetentionDays} hari, pada komputer kami sendiri dan di Google Drive.
          Selepas itu, Google mungkin mengambil masa sehingga kira-kira enam bulan untuk
          membuangnya daripada sistemnya. Jika kami memulihkan salinan sandaran, kami akan
          memadamkan akaun anda sekali lagi.
        </li>
        <li>
          <strong>E-mel.</strong> Kami memadamkan e-mel jemputan, e-mel penetapan semula
          kata laluan dan e-mel antara kita dalam tempoh {emailRetentionDays} hari selepas
          akaun anda dipadamkan. Mesej dalam aplikasi sembang kekal dalam sembang itu.
        </li>
        <li>
          <strong>Log keselamatan.</strong> Supabase merekodkan log masuk dan perubahan
          akaun bersama alamat e-mel anda. Kami boleh melihatnya selama kira-kira{" "}
          {securityLogHours} jam, tetapi kami tidak tahu bila Supabase memadamkannya.
        </li>
        <li>
          <strong>Penetapan semula kata laluan.</strong> Jika anda pernah memintanya, satu
          rekod teknikal mungkin kekal selepas akaun anda dipadamkan. Rekod itu
          mengandungi nombor akaun dalaman tanpa alamat e-mel, tetapi ia tidak tanpa nama
          sepenuhnya.
        </li>
      </ul>

      <h3>Pertanyaan dan perubahan</h3>
      <p>
        Hantar e-mel kepada {operator.name} di <ContactLink /> untuk sebarang pertanyaan
        atau aduan. Jika notis ini berubah dengan cara yang memberi kesan kepada anda,
        kami akan memaklumkan anda terlebih dahulu.
      </p>
    </section>
  );
}
