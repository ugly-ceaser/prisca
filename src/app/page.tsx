import Image from "next/image";
import Link from "next/link";
import { LiveSigns } from "@/components/LiveSigns";
import { Logo } from "@/components/Logo";
import { LOOKS } from "@/lib/signer-looks";
import styles from "./home.module.css";

export default function Home() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Logo />
        <nav aria-label="Main">
          <a className={styles.toSigns} href="#signs">See it sign</a>
          <Link href="/account/login">Sign in</Link>
        </nav>
      </header>

      <main>
        <section className={styles.hero}>
          <div className={styles.copy}>
            <h1>Everyone deserves to be understood.</h1>
            <p>Prisca is being built so Nigerian Sign Language users and English speakers can talk to each other directly.</p>
            <Link className={styles.button} href="/conversation/new">Start a conversation</Link>
          </div>
          <div id="signs" className={styles.signs}>
            <LiveSigns>
              <p>
                These movements come from a public Nigerian Sign Language dataset. Fluent signers haven&apos;t checked them
                yet, so please don&apos;t learn from them.
              </p>
            </LiveSigns>
          </div>
        </section>

        <section className={styles.how}>
          <h2>One conversation, two languages</h2>
          <dl>
            <div>
              <dt>You sign.</dt>
              <dd>They read it in English.</dd>
            </div>
            <div>
              <dt>They speak or type.</dt>
              <dd>You see it signed.</dd>
            </div>
          </dl>
          <p>
            When Prisca isn&apos;t sure what you signed, it will ask you instead of guessing. We&apos;re building it now,
            starting with 30 signs for a visit to a clinic.
          </p>
        </section>

        <section className={styles.story} aria-label="The story behind Prisca">
          <Image className={styles.falcon} src="/brand/falcon.webp" alt="A falcon in flight, wings raised, lit by the sunset" width={960} height={823} sizes="(max-width: 56rem) 80vw, 44vw" />
          <div>
            <p className={styles.passage}>
              Like the falcon, she carries a quiet strength beneath her gentle spirit — graceful, <span>free-spirited</span>, full
              of joy, and stronger than the world may ever realise.
            </p>
            <p className={styles.inspired}>Prisca is inspired by her.</p>
          </div>
        </section>

        <section className={styles.closing}>
          <p>Built for everyone who deserves to be heard, understood and free to communicate without barriers.</p>
          <div className={styles.lineup} aria-hidden="true">
            {Object.keys(LOOKS).map((look) => (
              <Image key={look} src={`/avatar/${look}/figure.webp`} alt="" width={1000} height={1000} sizes="(max-width: 56rem) 60vw, 40vw" />
            ))}
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <p>
          Signs adapted from the{" "}
          <a href="https://www.kaggle.com/datasets/adelekeadeniyan/nsl-212-benchmark-dataset">
            Nigerian Sign Language 212 dataset
          </a>{" "}
          by Adeleke Adeniyan. The 3D signer is from the{" "}
          <a href="https://github.com/microsoft/Microsoft-Rocketbox">Microsoft Rocketbox</a> library.
        </p>
      </footer>
    </div>
  );
}
