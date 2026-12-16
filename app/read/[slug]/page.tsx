import Reader from "@/components/Reader";

export default function ReadPage({ params }: { params: { slug: string } }) {
  return <Reader slug={params.slug} />;
}
