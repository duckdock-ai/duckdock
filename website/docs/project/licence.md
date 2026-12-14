---
title: Licence
description: DuckDock is fair-code, under the Sustainable Use License. Which licence covers which files, and where to read the terms.
---

# Licence

DuckDock is [fair-code](https://faircode.io): the source is public, and you may use and change it for your
own work; selling it or offering it to others as a service needs an agreement. The copyright holder is the [`duckdock-ai`](https://github.com/duckdock-ai) organisation. This
page says which licence covers which part and quotes the terms that matter most. **It does not replace the licence files.** The terms are the text of
[`LICENSE.md`](https://github.com/duckdock-ai/duckdock/blob/main/LICENSE.md) and
[`LICENSE_EE.md`](https://github.com/duckdock-ai/duckdock/blob/main/LICENSE_EE.md) in the repository.

## Which licence covers what

`LICENSE.md` licenses the parts of DuckDock as follows.

| Part | Licence |
|---|---|
| Files with `.ee.` in their name, or inside a directory whose name ends in `.ee` | The DuckDock Enterprise Licence in `LICENSE_EE.md`. |
| Components of other authors included in DuckDock | The licence their owners gave them; see `THIRD_PARTY.md`. |
| The name DuckDock, the logo, the duck mascots and the artwork of the website | Not licensed by `LICENSE.md`. `TRADEMARK.md` says what may be done with them. |
| Everything else | The Sustainable Use License, version 1.0. |

Only the default branch is licensed. Other branches are work in progress and carry no licence.

## The Sustainable Use License

`LICENSE.md` sums the licence up in its own words:

> In short, and without replacing the terms: you may use and change DuckDock for your own work, inside your
> organisation or for yourself. Selling it, offering it to others as a hosted or managed service, or shipping
> it as part of a paid product needs a separate agreement with the copyright holder.

The grant, quoted from the licence:

> The licensor grants you a non-exclusive, royalty-free, worldwide, non-sublicensable, non-transferable
> license to use, copy, distribute, make available, and prepare derivative works of the software, in each case
> subject to the limitations below.

The limitations, quoted from the licence:

> You may use or modify the software only for your own internal business purposes or for non-commercial or
> personal use. You may distribute the software or provide it to others only if you do so free of charge for
> non-commercial purposes. You may not alter, remove, or obscure any licensing, copyright, or other notices of
> the licensor in the software. Any use of the licensor’s trademarks is subject to applicable law.

The notices it asks for, quoted from the licence:

> You must ensure that anyone who gets a copy of any part of the software from you also gets a copy of these
> terms. If you modify the software, you must include in any modified copies of the software a prominent
> notice stating that you have modified the software.

The licence also has sections on acceptance, patents, termination, liability and definitions. Read them in
[`LICENSE.md`](https://github.com/duckdock-ai/duckdock/blob/main/LICENSE.md).

## The Enterprise Licence

The code of the features for several people working together is in the same repository, in files with `.ee.`
in their name. `LICENSE_EE.md` covers those files. Quoted from it:

> **Production use needs a certificate.** You may use the Enterprise Files in production only while you hold a
> valid DuckDock licence certificate from the copyright holder that covers that use, and only within what the
> certificate allows.

> **Reading, development and testing are free.** You may read the Enterprise Files, and copy and change them
> to develop and test, without a certificate.

It also says what may be done with changes to those files, what may not be done with them, and that they come
without warranty. Read it in
[`LICENSE_EE.md`](https://github.com/duckdock-ai/duckdock/blob/main/LICENSE_EE.md).

### What needs a certificate in the product {#the-certificate}

DuckDock for one person on their own machine works in full without a certificate; the product calls this the
Community plan. What a certificate turns on is the work of several people: opening DuckDock to people by
invite, invites, roles and sign-in.

- A certificate is a signed record: issued to whom, the plan, the features, the quotas and the term. DuckDock
  checks the signature with a built-in public key and contacts nothing.
- It is stored in the settings, or given at start in the `DUCKDOCK_LICENSE_CERT` variable. The commands are
  `license.show`, `license.activate` and `license.remove`.
- Without a valid certificate, or beyond the number of seats, only the owner signs in. The data goes nowhere
  in that case.

## The name, the logo and the ducks

The licence of the source code does not cover the name DuckDock, the logo or the duck mascots.
[`TRADEMARK.md`](https://github.com/duckdock-ai/duckdock/blob/main/TRADEMARK.md) lists what you may do
without asking, such as saying truthfully that your tool works with DuckDock, and what needs agreement, such
as naming a fork or a product "DuckDock". A changed copy that you give to others gets its own name, its own
logo and its own characters.

## Work of other authors

Dependencies are installed from the package registry and are not part of the repository; each keeps the
licence its authors gave it.
[`THIRD_PARTY.md`](https://github.com/duckdock-ai/duckdock/blob/main/THIRD_PARTY.md) records copied code and
the icons of other services.

## Contributions

Opening a pull request means agreeing to the contributor licence agreement in the repository. See
[Contributing](./contributing.md#rights).
