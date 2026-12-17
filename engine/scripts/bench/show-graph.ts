// Print a matter graph's headline, clusters and insights (for review).
//   npx tsx scripts/bench/show-graph.ts <matter>
import { db } from '../../src/pb.js';
const pb = await db();
const r = await pb.collection('matter_graphs').getFirstListItem<any>(pb.filter('matter = {:m}', { m: process.argv[2] }));
const g = r.graph;
console.log('HEADLINE:', g.headline);
for (const c of g.communities) console.log(`C${c.id} ${c.label} (${c.size}): ${c.summary}`);
for (const i of g.insights) console.log(`\n[${i.kind}/${i.weight}] ${i.title}\n  ${i.detail}\n  nodes: ${i.nodes.map((n: string) => g.nodes.find((x: any) => x.id === n)?.label || n).join(' | ')}`);
process.exit(0);
