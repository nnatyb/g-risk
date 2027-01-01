*English · [Français](fr/grc-hub.md)*

# GRC Hub: show your risks in CYPHER GRC-Hub

CYPHER GRC-Hub is a separate, paid application for audits, incidents, controls and documents. Connected to it, CYPHER-Risk stays the only place where risks are edited, and the GRC Hub shows a list of them, their visuals and their reports.

CYPHER-Risk remains free and works in full without a GRC Hub. Nothing is connected by default.

## Before you start

- You are an administrator of CYPHER-Risk, and someone who manages the GRC Hub can create a connection key.
- **CYPHER-Risk uses HTTPS**, with a certificate that people's browsers trust. Otherwise the visuals stay empty. See [Installing for your organization](DEPLOYMENT.md).
- **CYPHER-Risk is shared on the network**, if people see the GRC Hub from other computers. Installed for one computer only, its visuals show only on that computer.
- The server of CYPHER-Risk can reach the address of the GRC Hub. The GRC Hub never calls CYPHER-Risk.

## 1. Connect

1. In CYPHER-Risk, open *Administration → GRC Hub*. **Address of CYPHER-Risk** is what the GRC Hub asks for: choose **Copy the address**.
2. In the GRC Hub, open the CYPHER-Risk connection, enter that address and create a key. It is shown once.
3. Back in CYPHER-Risk, on the same page, enter the address of the GRC Hub, paste the key and choose **Connect**.
4. If the GRC Hub made its own certificate, CYPHER-Risk shows its fingerprint. Accept it only if the GRC Hub shows the same one. When that certificate is renewed, accept the new one in the same place.
5. Tick the registers the GRC Hub may receive.

### Which address?

| The page says | What it means |
|---|---|
| Nothing more than the address | It works from other computers. Use it. |
| *This address only works on the computer where CYPHER-Risk is installed* | It starts with `https://localhost`. Use it only if the GRC Hub is opened on that same computer. |
| *CYPHER-Risk does not have an address for the GRC Hub yet* | It has no HTTPS, or something after the name, and the GRC Hub refuses it. |

In the last two cases, **Get an address that works on every computer** gives the steps, as a message you can follow or send to the person who manages that computer.

**You are not an administrator of CYPHER-Risk?** The page is not in your menu. Ask an administrator of CYPHER-Risk for the address shown there.

## 2. Send a register

In the register, open **Versions** and choose **Send to GRC Hub**. CYPHER-Risk keeps a frozen version, or you choose an earlier one, and sends it. You need the right to edit the register.

The GRC Hub shows that version until you send another. What you change in between stays in CYPHER-Risk, and the Versions tab says which version the GRC Hub shows. That version cannot be deleted while it is shown.

If the GRC Hub does not answer, the version waits and leaves by itself later, even after a restart. The connection page says what is waiting and why.

## 3. What the GRC Hub receives

- For each risk: reference, title, status, level before and after treatment, treatment decision, acceptance, owner with their email address, review date, and a link back to CYPHER-Risk.
- If the GRC Hub asks for them: the treatment actions, with their owner, dates and the controls they help to meet.
- For the register: its name, its method, its levels and the name of the version.

Visuals and reports are not copied. The browser reads them from CYPHER-Risk, in a frame that only your GRC Hub may show, with a pass the GRC Hub makes for each person, valid for 5 minutes. **The GRC Hub decides who sees them**: someone with access to risks there can read the full report of a register you sent, even without an account in CYPHER-Risk.

## 4. Sign in from the GRC Hub

On the connection page, choose what happens when someone opens CYPHER-Risk from the GRC Hub:

| Choice | Good for |
|---|---|
| They sign in to CYPHER-Risk as usual | The simplest start |
| They sign in with your sign-in service, such as Microsoft Entra ID | Companies where both applications use the same service. Set it up first in *Sign-in & directories* |
| The GRC Hub signs them in | Companies without such a service, when the GRC Hub offers it |

With the last choice, an account is created at the first visit, as risk manager, member or auditor, never as administrator. Registers still have to be shared with the person. An auditor reads every register, drafts included.

## 5. Stop

- **Untick a register**: the GRC Hub marks its risks as closed and no longer shows its visuals.
- **Disconnect**: CYPHER-Risk stops sending and its visuals no longer show. What the GRC Hub already received stays there.

Nothing is deleted in CYPHER-Risk in either case.

## If something does not work

| What you see | What to do |
|---|---|
| The visuals stay empty | Open the address of CYPHER-Risk in the same browser. If it warns about the certificate, or does not open, fix that first. |
| The visuals work for you but not for others | CYPHER-Risk answers only on its own computer. Share it on the network. |
| **Stopped** on the connection page | The GRC Hub refused the key, or the clocks of the two servers differ by more than 5 minutes. Correct it, then choose **Try again now**. |
| **Not answering** | Nothing is lost. CYPHER-Risk tries again after 1, 5, 15 and 60 minutes, then every hour. |
| The key belongs to another installation | A key works for one installation. Create a new key in the GRC Hub. |

For developers, the format is described in [CYPHER Connect](cypher-connect.md).
