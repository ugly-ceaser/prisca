import Image from "next/image";
import Link from "next/link";
import { Newsreader } from "next/font/google";
import { LiveSigns } from "@/components/LiveSigns";
import styles from "./home.module.css";

const story = Newsreader({ variable: "--font-story", subsets: ["latin"] });

export default function Home() {
  return (
    <div className={`${styles.page} ${story.variable}`}>
      <header className={styles.header}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG needs no optimising */}
        <img src="/brand/logo.svg" alt="Prisca" width={131} height={40} />
        <nav aria-label="Main">
          <a href="#signs">See it sign</a>
          <Link href="/account/login">Sign in</Link>
        </nav>
      </header>

      <main>
        <section className={styles.hero}>
          <Image
            className={styles.photo}
            src="/brand/hero.webp"
            alt="A woman smiles up at the evening sky as she signs. Light flows from her hands and becomes written words."
            width={1672}
            height={941}
            sizes="(max-width: 52rem) 215vw, 108vw"
            priority
          />
          <div className={styles.heroCopy}>
            <h1>Everyone deserves to be understood.</h1>
            <p>Prisca is being built so Nigerian Sign Language users and English speakers can talk to each other directly.</p>
          </div>
        </section>

        <section className={styles.story} aria-label="The story behind Prisca">
          <Image className={styles.falcon} src="/brand/falcon.webp" alt="A falcon in flight, wings raised, lit by the sunset" width={960} height={823} sizes="(max-width: 52rem) 70vw, 36rem" />
          <div className={styles.storyCopy}>
            <p className={styles.passage}>
              Like the falcon, she carries a quiet strength beneath her gentle spirit — graceful, <span>free-spirited</span>, full
              of joy, and stronger than the world may ever realise.
            </p>
            <p className={styles.inspired}>Prisca is inspired by her.</p>
          </div>
        </section>

        <section id="signs" className={styles.signs}>
          <h2>Tap a word to see it signed</h2>
          <LiveSigns />
          <p className={styles.note}>
            These movements come from a public Nigerian Sign Language dataset. Fluent signers haven&apos;t checked them
            yet, so please don&apos;t learn from them.
          </p>
        </section>

        <div className={styles.dusk} aria-hidden="true" />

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

        <section className={styles.closing}>
          <p>Built for everyone who deserves to be heard, understood and free to communicate without barriers.</p>
          <Link className={styles.startConversation} href="/conversation/new">Start a conversation</Link>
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
