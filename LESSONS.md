# What we learned building Sidecar

Sidecar started as a tool for ourselves. We were trying to market a group travel app called Hoku and kept running out of things to post. So we built something that looked at our past posts, worked out what had done well, and wrote new ones to schedule in bulk.

It became more useful to us than the travel app, so we turned it into a product. By the end it published to six networks and had analytics, a mobile app, billing and a lot of AI.

It never got traction. Here is what we would tell ourselves at the start.

## People were already tired of AI content

AI writing was our headline feature. We posted Sidecar on Hacker News in January 2026 as an "AI Social Manager" that "analyzes past hits to write new posts." The post got 5 points and one reply from someone other than us:

> "Something along these lines gets posted fairly regularly, and I'm not sure where the disconnect is, but the answer remains the same: People do not want LLM-generated marketing thrown in their face."
>
> [Hacker News, January 12, 2026](https://news.ycombinator.com/item?id=46591476)

One comment is not market research, but it matched the reaction we kept running into: great, more AI content.

We had been thinking about the person writing the posts, who wanted to save time. We hadn't thought enough about the people reading them, who didn't want more of it. Scheduling and analytics solved a real problem without that baggage, and we led with the part people were sick of.

## The market was full, and the tools were already embedded

We put a small budget into Google Ads. That put us up against established companies for the attention of people who already had a tool.

Being cheaper or having one more feature doesn't count for much there. Marketing teams have their scheduler built into how they work: the accounts are connected, the calendar is full, the approvals and reports run through it. Social media professionals know those tools well and are expected to know them. Switching costs them time and risk, and we never gave them a strong enough reason.

We were asking people to replace something that worked. A small new product has a better chance where people have nothing, or where they already dislike what they have.

## We kept building when we should have been selling

Our busiest months of coding were December 2025 and January 2026. We added networks, languages, a referral program, link-in-bio pages and a set of free tools. Each one felt like progress, and none of them answered whether anyone wanted the product.

We had set a deadline: no traction by early March 2026 and we move on. We mostly did. Then in the autumn we came back and spent weeks on a redesign, a TypeScript migration and more fixes, for a product that still had no audience. The code got better and the outcome didn't change.

A deadline only helps if you also decide what stopping means.

## What we do differently now

Atrium, our client portal, launched in March 2026. We picked it because we needed it for our own clients and couldn't find a good open source option. It is open for anyone to self-host, and people outside the team have contributed to it.

- **Look for a gap before writing code.** We checked what already existed first.
- **Lead with the problem.** AI can be part of a product without being the pitch.
- **Get it in front of people early.** Feedback on something small beats silence on something finished.

## Why we are releasing the code

There is a lot of work in here that someone else shouldn't have to repeat, mainly connecting to six social networks and publishing to them on a schedule. If it saves you a few weeks, that is a better ending than a private repo.

Take what is useful. The [README](README.md) points to the best parts.
