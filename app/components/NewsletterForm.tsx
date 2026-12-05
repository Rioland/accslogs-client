export default function NewsletterForm() {
  return (
    <div>
      <h3 className="font-semibold mb-2">Subscribe to Newsletter</h3>
      <p className="text-sm text-gray-600 mb-4">
        Stay updated with our latest offers and news
      </p>

      {/* min-w-0 lets the field shrink: without it the input's default width
          pushed the whole footer past the screen on 360px phones. */}
      <form className="flex w-full max-w-sm">
        <input
          type="email"
          placeholder="Enter Your Email..."
          className="min-w-0 flex-1 border border-gray-300 rounded-l-md px-4 py-2 text-base sm:text-sm focus:outline-none"
        />
        <button
          type="submit"
          className="shrink-0 bg-[#F87D1F] hover:bg-[#e06b10] text-white px-4 py-2 rounded-r-md text-sm transition-colors"
        >
          Subscribe
        </button>
      </form>
    </div>
  );
}
