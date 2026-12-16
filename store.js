"use strict";

/* =====================================================================
   BURGER KINGDOM - SHARED DATA LAYER  (store.js)
   ---------------------------------------------------------------------
   Every module (Promotions, Feedback, Rewards, Cart, Account) reads and
   writes through this file, so data is shared instead of duplicated:

     users / session  -> who is logged in, and their role
     ledger           -> every point earned or spent (balance = sum)
     promotions       -> offers, read by the pricing engine at checkout
     rewards / redemptions -> reward catalogue and issued vouchers
     feedback         -> customer opinions, moderated by staff
     cart / orders    -> cart, pricing engine, order placement

   Storage: browser localStorage (keys are prefixed "bk_"). No server or
   database is needed to run the project.
===================================================================== */

const BK = (function () {

    /* ------------------------------------------------------------------
       1. BUSINESS RULES (change numbers here, not all over the code)
    ------------------------------------------------------------------ */
    const SEED_VERSION = "2026-11-19-modules1-2";   // unchanged on purpose: add-ons do not need re-seeding

    const RULES = {
        pointsPerRM: 1,                              // 1 point per RM1 paid
        storeTimeZone: "Asia/Kuala_Lumpur",
        welcomeBonus: 50,                            // given on registration
        feedbackPoints: { ACCEPTED: 20 },
        voucherValidDays: 30,
        maxActiveVouchers: 5,                        // per customer
        maxQtyPerItem: 20,                           // per cart line
        maxPendingFeedback: 5                        // per customer
    };

    const TIERS = [
        { key: "BRONZE", label: "Bronze", min: 0,   multiplier: 1 },
        { key: "SILVER", label: "Silver", min: 300, multiplier: 1.25 },
        { key: "GOLD",   label: "Gold",   min: 800, multiplier: 1.5 }
    ];

    const FEEDBACK_CATEGORIES = [
        { key: "FOOD_QUALITY", label: "Food Quality" },
        { key: "SERVICE",      label: "Service" },
        { key: "CLEANLINESS",  label: "Cleanliness & Ambience" },
        { key: "PRICING",      label: "Pricing & Value" },
        { key: "SUGGESTION",   label: "Suggestion / New Idea" },
        { key: "OTHER",        label: "Other" }
    ];

    /* Local catalogue keeps the complete menu available without the optional PHP API. */
    const MENU = [
        { id: 1, name: "The Royal Classic", category: "Burger", price: 15.00, emoji: "🍔", description: "A grilled beef patty with fresh lettuce, melted cheese and signature sauce." },
        { id: 2, name: "The Golden Crown", category: "Burger", price: 19.00, emoji: "🍔", description: "A premium double beef burger with cheddar and caramelised onions." },
        { id: 3, name: "Golden Heritage Fries", category: "Side", price: 8.00, emoji: "🍟", description: "Golden, crispy fries seasoned to perfection." },
        { id: 4, name: "Crown Chicken Burger", category: "Burger", price: 14.00, emoji: "🍗", description: "Crispy golden chicken fillet with lettuce, pickles and creamy royal mayo." },
        { id: 5, name: "Onion Ring Tower", category: "Side", price: 7.00, emoji: "🧅", description: "A tower of thick-cut onion rings in a crunchy golden batter." },
        { id: 6, name: "Royal Cola", category: "Drink", price: 5.00, emoji: "🥤", description: "Ice-cold cola served over ice in a chilled cup." },
        { id: 7, name: "Iced Lemon Tea", category: "Drink", price: 5.50, emoji: "🍋", description: "House-brewed black tea poured over ice with fresh lemon." },
        { id: 8, name: "Chocolate Milkshake", category: "Drink", price: 9.00, emoji: "🍫", description: "A thick, creamy milkshake blended with rich chocolate." },
        { id: 9, name: "Smoky BBQ Bacon Stack", category: "Burger", price: 21.00, emoji: "🍔", description: "Flame-grilled beef, crisp bacon, smoked cheddar and tangy barbecue glaze." },
        { id: 10, name: "Crispy Pepper Jack Chicken", category: "Burger", price: 17.00, emoji: "🍔", description: "Crunchy chicken, spicy pepper jack cheese, lettuce and cool ranch sauce." },
        { id: 11, name: "Spicy Jalapeno Crown", category: "Burger", price: 18.50, emoji: "🍔", description: "A juicy beef patty crowned with jalapenos, pepper cheese and chili mayo." },
        { id: 12, name: "Mushroom Swiss Royale", category: "Burger", price: 19.50, emoji: "🍔", description: "Sautéed mushrooms and melted Swiss cheese over a seasoned beef patty." },
        { id: 13, name: "Maple Breakfast Burger", category: "Burger", price: 16.50, emoji: "🍔", description: "A breakfast beef patty with fried egg, cheddar and a touch of maple." },
        { id: 14, name: "Double Smokehouse", category: "Burger", price: 23.00, emoji: "🍔", description: "Two flame-grilled patties layered with smoky sauce and crunchy onions." },
        { id: 15, name: "Truffle Garden Veggie", category: "Burger", price: 18.00, emoji: "🍔", description: "A hearty vegetable patty with greens, Swiss cheese and truffle aioli." },
        { id: 16, name: "Southern Crispy Chicken", category: "Burger", price: 16.00, emoji: "🍔", description: "Buttermilk-crisp chicken with pickles, shredded lettuce and creamy slaw." },
        { id: 17, name: "Firecracker Beef", category: "Burger", price: 18.50, emoji: "🍔", description: "Grilled beef with fiery chili relish, pepper jack and cool crisp lettuce." },
        { id: 18, name: "Hawaiian Pineapple Grill", category: "Burger", price: 17.50, emoji: "🍔", description: "Beef, charred pineapple, melted cheese and sweet island barbecue sauce." },
        { id: 19, name: "Blue Cheese Royale", category: "Burger", price: 20.00, emoji: "🍔", description: "A bold beef burger with blue cheese, baby greens and caramelised onions." },
        { id: 20, name: "Crispy Fish Fillet", category: "Burger", price: 16.50, emoji: "🍔", description: "Golden battered fish with lettuce, tartar sauce and a squeeze of lemon." },
        { id: 21, name: "Korean Gochujang Chicken", category: "Burger", price: 18.00, emoji: "🍔", description: "Crispy chicken glazed in sweet-spicy gochujang with sesame slaw." },
        { id: 22, name: "Black Pepper Beef Melt", category: "Burger", price: 19.00, emoji: "🍔", description: "Pepper-crusted beef, melted provolone and savoury black pepper gravy." },
        { id: 23, name: "Avocado Sunrise", category: "Burger", price: 19.50, emoji: "🍔", description: "Grilled beef topped with creamy avocado, tomato and a sunny fried egg." },
        { id: 24, name: "Texas Brisket Stack", category: "Burger", price: 22.00, emoji: "🍔", description: "Slow-cooked brisket, crunchy slaw, pickles and Texas-style barbecue sauce." },
        { id: 25, name: "Garlic Parmesan Chicken", category: "Burger", price: 17.50, emoji: "🍔", description: "Crispy chicken tossed in garlic parmesan with lettuce and creamy herb mayo." },
        { id: 26, name: "Zesty Peri-Peri Burger", category: "Burger", price: 18.00, emoji: "🍔", description: "Flame-grilled chicken with bright peri-peri sauce and crunchy cabbage." },
        { id: 27, name: "Teriyaki Pineapple Chicken", category: "Burger", price: 18.50, emoji: "🍔", description: "Grilled chicken glazed with teriyaki, sweet pineapple and sesame greens." },
        { id: 28, name: "The Big Kingdom Triple", category: "Burger", price: 26.00, emoji: "🍔", description: "Three flame-grilled beef patties stacked with cheddar and royal sauce." },
        { id: 29, name: "Garden Falafel Burger", category: "Burger", price: 16.00, emoji: "🍔", description: "Crispy herb falafel, tomato, cucumber and lemon tahini in a toasted bun." },
        { id: 30, name: "Caramelised Onion Swiss", category: "Burger", price: 19.00, emoji: "🍔", description: "Beef and nutty Swiss cheese finished with slow-cooked sweet onions." },
        { id: 31, name: "Nashville Hot Chicken", category: "Burger", price: 18.50, emoji: "🍔", description: "Crispy hot-spiced chicken with pickles and a cooling buttermilk drizzle." },
        { id: 32, name: "Pepperoni Pizza Burger", category: "Burger", price: 20.00, emoji: "🍔", description: "Beef, pepperoni, mozzarella and tomato sauce bring pizza-night flavour." },
        { id: 33, name: "Sweet Chili Crispy Fish", category: "Burger", price: 17.00, emoji: "🍔", description: "Crunchy fish fillet dressed with sweet chili, lime slaw and fresh greens." },
        { id: 34, name: "Pesto Mozzarella Garden", category: "Burger", price: 18.00, emoji: "🍔", description: "A garden patty with fresh mozzarella, tomato and fragrant basil pesto." },
        { id: 35, name: "Rendang Beef Burger", category: "Burger", price: 19.50, emoji: "🍔", description: "Grilled beef layered with aromatic rendang relish and crisp cucumber." },
        { id: 36, name: "Sambal Ayam Burger", category: "Burger", price: 17.50, emoji: "🍔", description: "Crispy chicken, fiery sambal, crunchy lettuce and cooling cucumber." },
        { id: 37, name: "Lemongrass Chicken Burger", category: "Burger", price: 17.00, emoji: "🍔", description: "Grilled lemongrass chicken with pickled carrot and fragrant herb mayo." },
        { id: 38, name: "Satay Peanut Crunch", category: "Burger", price: 18.00, emoji: "🍔", description: "Juicy chicken with satay peanut sauce, cucumber and toasted peanuts." },
        { id: 39, name: "Malaysian Breakfast Burger", category: "Burger", price: 16.50, emoji: "🍔", description: "A beef patty with fried egg, spiced coconut sambal and crisp greens." },
        { id: 40, name: "Crispy Tofu Royale", category: "Burger", price: 16.00, emoji: "🍔", description: "Golden tofu, crunchy cabbage, pickled vegetables and sesame soy dressing." },
        { id: 41, name: "Smoked Gouda Brisket", category: "Burger", price: 22.50, emoji: "🍔", description: "Tender brisket and smoked Gouda with peppery greens on a toasted bun." },
        { id: 42, name: "Pickleback Crunch Burger", category: "Burger", price: 17.50, emoji: "🍔", description: "Crispy chicken, extra tangy pickles and dill ranch in a soft bun." },
        { id: 43, name: "Cajun Shrimp Burger", category: "Burger", price: 20.00, emoji: "🍔", description: "Cajun-seasoned shrimp patty with lemon slaw and a smoky remoulade." },
        { id: 44, name: "Chili Cheese Champion", category: "Burger", price: 19.00, emoji: "🍔", description: "Beef smothered in hearty chili, melted cheddar and crunchy onion." },
        { id: 45, name: "The Crownless Veggie", category: "Burger", price: 16.50, emoji: "🍔", description: "A colourful plant-based patty with tomato, lettuce and avocado spread." },
        { id: 46, name: "Loaded Cheddar Fries", category: "Side", price: 11.00, emoji: "🍟", description: "Crisp fries blanketed in warm cheddar sauce and spring onions." },
        { id: 47, name: "Truffle Parmesan Fries", category: "Side", price: 12.00, emoji: "🍟", description: "Golden fries tossed with parmesan, herbs and fragrant truffle oil." },
        { id: 48, name: "Sweet Potato Fries", category: "Side", price: 9.00, emoji: "🍟", description: "Naturally sweet, crisp-edged fries served with a light pepper seasoning." },
        { id: 49, name: "Kingdom Curly Fries", category: "Side", price: 9.00, emoji: "🍟", description: "Spiralled potatoes with a crunchy seasoned coating and fluffy centres." },
        { id: 50, name: "Waffle Cut Fries", category: "Side", price: 9.50, emoji: "🍟", description: "Lattice-cut potato fries fried golden and finished with sea salt." },
        { id: 51, name: "Garlic Herb Potato Wedges", category: "Side", price: 9.00, emoji: "🥔", description: "Thick potato wedges roasted with garlic, rosemary and cracked pepper." },
        { id: 52, name: "Chili Cheese Fries", category: "Side", price: 12.00, emoji: "🍟", description: "Crispy fries topped with slow-simmered chili and melted cheese." },
        { id: 53, name: "Royal Poutine", category: "Side", price: 13.00, emoji: "🍟", description: "Hot fries with cheese curds and rich savoury gravy." },
        { id: 54, name: "Mac and Cheese Bites", category: "Side", price: 10.00, emoji: "🧀", description: "Creamy macaroni and cheddar in a crunchy golden bite-sized shell." },
        { id: 55, name: "Mozzarella Dippers", category: "Side", price: 10.00, emoji: "🧀", description: "Stretchy mozzarella sticks with a crisp crumb and tomato dip." },
        { id: 56, name: "Jalapeno Cheese Poppers", category: "Side", price: 10.50, emoji: "🌶️", description: "Mildly spicy jalapenos filled with cream cheese and lightly breaded." },
        { id: 57, name: "Crispy Chicken Tenders", category: "Side", price: 12.00, emoji: "🍗", description: "Tender chicken strips in a crunchy golden crumb with royal dip." },
        { id: 58, name: "Spicy Kingdom Wings", category: "Side", price: 14.00, emoji: "🍗", description: "Juicy chicken wings coated in a lively house-made chili glaze." },
        { id: 59, name: "Honey BBQ Wings", category: "Side", price: 14.00, emoji: "🍗", description: "Oven-finished wings lacquered in sweet honey barbecue sauce." },
        { id: 60, name: "Golden Chicken Nuggets", category: "Side", price: 9.00, emoji: "🍗", description: "Bite-sized chicken nuggets with a delicate crisp coating." },
        { id: 61, name: "Popcorn Chicken", category: "Side", price: 10.00, emoji: "🍗", description: "A shareable bowl of crunchy, bite-sized seasoned chicken." },
        { id: 62, name: "Charred Corn Ribs", category: "Side", price: 9.00, emoji: "🌽", description: "Sweet corn wedges grilled and brushed with lime butter." },
        { id: 63, name: "Little Garden Salad", category: "Side", price: 8.50, emoji: "🥗", description: "Crisp garden leaves, cherry tomatoes, cucumber and house vinaigrette." },
        { id: 64, name: "Classic Caesar Salad", category: "Side", price: 11.00, emoji: "🥗", description: "Crisp romaine, parmesan, crunchy croutons and creamy Caesar dressing." },
        { id: 65, name: "Creamy Kingdom Slaw", category: "Side", price: 7.00, emoji: "🥗", description: "Shredded cabbage and carrot folded through a tangy creamy dressing." },
        { id: 66, name: "Cheesy Garlic Bread", category: "Side", price: 8.50, emoji: "🍞", description: "Toasted bread with whipped garlic butter and bubbling mozzarella." },
        { id: 67, name: "Royal Nacho Supreme", category: "Side", price: 12.00, emoji: "🌮", description: "Crunchy tortilla chips with melted cheese, salsa and jalapeno." },
        { id: 68, name: "Dill Fried Pickles", category: "Side", price: 9.00, emoji: "🥒", description: "Tangy pickle slices in a crisp dill crumb with cool ranch dip." },
        { id: 69, name: "Crispy Shrimp Bites", category: "Side", price: 13.00, emoji: "🍤", description: "Lightly battered shrimp with lemon and a zesty dipping sauce." },
        { id: 70, name: "Creamy Mashed Potatoes", category: "Side", price: 8.00, emoji: "🥔", description: "Smooth buttery mashed potatoes with a warm savoury gravy." },
        { id: 71, name: "Vanilla Bean Milkshake", category: "Drink", price: 9.00, emoji: "🥤", description: "A thick vanilla bean shake topped with a cloud of whipped cream." },
        { id: 72, name: "Strawberry Milkshake", category: "Drink", price: 9.00, emoji: "🥤", description: "Creamy strawberry shake blended with sweet berry puree." },
        { id: 73, name: "Salted Caramel Shake", category: "Drink", price: 10.00, emoji: "🥤", description: "A smooth caramel milkshake balanced with a pinch of sea salt." },
        { id: 74, name: "Mango Sunshine Smoothie", category: "Drink", price: 10.00, emoji: "🥭", description: "A cool tropical blend of ripe mango, yoghurt and crushed ice." },
        { id: 75, name: "Strawberry Banana Smoothie", category: "Drink", price: 10.00, emoji: "🍓", description: "Fresh strawberries and banana blended into a bright, creamy smoothie." },
        { id: 76, name: "Iced Royal Mocha", category: "Drink", price: 9.50, emoji: "☕", description: "Chilled espresso and chocolate milk poured over ice." },
        { id: 77, name: "Slow Brewed Cold Coffee", category: "Drink", price: 8.50, emoji: "☕", description: "Smooth cold-brew coffee steeped slowly and served over ice." },
        { id: 78, name: "Vanilla Crown Latte", category: "Drink", price: 9.00, emoji: "☕", description: "Fresh espresso softened with steamed milk and vanilla." },
        { id: 79, name: "Iced Matcha Latte", category: "Drink", price: 10.00, emoji: "🍵", description: "Earthy green tea whisked smooth with milk and served chilled." },
        { id: 80, name: "Peach Garden Iced Tea", category: "Drink", price: 6.50, emoji: "🍑", description: "Black tea over ice with fragrant peach and a slice of citrus." },
        { id: 81, name: "Sparkling Lime Cooler", category: "Drink", price: 6.00, emoji: "🍋", description: "Bubbly sparkling water brightened with fresh lime and mint." },
        { id: 82, name: "Mango Passion Fizz", category: "Drink", price: 7.50, emoji: "🥭", description: "A tropical sparkling cooler with mango and tangy passion fruit." },
        { id: 83, name: "Orange Grove Soda", category: "Drink", price: 5.50, emoji: "🍊", description: "A fizzy orange drink served cold with a fresh orange wheel." },
        { id: 84, name: "Root Beer Float", category: "Drink", price: 8.50, emoji: "🥤", description: "Chilled root beer topped with a scoop of vanilla ice cream." },
        { id: 85, name: "Still Spring Water", category: "Drink", price: 3.00, emoji: "💧", description: "Pure, refreshing bottled water served chilled." },
        { id: 86, name: "Fresh Watermelon Juice", category: "Drink", price: 7.00, emoji: "🍉", description: "Freshly blended watermelon served cold for a naturally sweet refreshment." },
        { id: 87, name: "Pandan Coconut Cooler", category: "Drink", price: 8.00, emoji: "🥥", description: "A fragrant pandan and coconut drink poured over plenty of ice." },
        { id: 88, name: "Warm Fudge Brownie", category: "Dessert", price: 9.00, emoji: "🍫", description: "A warm, fudgy chocolate brownie with a soft centre and crisp top." },
        { id: 89, name: "New York Cheesecake", category: "Dessert", price: 11.00, emoji: "🍰", description: "Velvety baked cheesecake on a buttery biscuit base." },
        { id: 90, name: "Caramel Apple Pie", category: "Dessert", price: 8.00, emoji: "🥧", description: "Cinnamon apples wrapped in flaky pastry with a caramel drizzle." },
        { id: 91, name: "Cinnamon Sugar Donuts", category: "Dessert", price: 8.50, emoji: "🍩", description: "Soft golden mini donuts rolled in warm cinnamon sugar." },
        { id: 92, name: "Vanilla Soft Serve", category: "Dessert", price: 5.00, emoji: "🍦", description: "Smooth swirls of classic vanilla soft-serve ice cream." },
        { id: 93, name: "Chocolate Crown Sundae", category: "Dessert", price: 8.00, emoji: "🍨", description: "Vanilla ice cream crowned with glossy chocolate sauce and sprinkles." },
        { id: 94, name: "Strawberry Shortcake", category: "Dessert", price: 10.00, emoji: "🍰", description: "Tender sponge layered with fresh strawberries and whipped cream." },
        { id: 95, name: "Golden Churro Bites", category: "Dessert", price: 8.00, emoji: "🍩", description: "Crisp cinnamon-dusted churros served with warm chocolate dip." },
        { id: 96, name: "Lemon Crown Tart", category: "Dessert", price: 9.50, emoji: "🍋", description: "Buttery pastry filled with bright lemon curd and toasted meringue." },
        { id: 97, name: "Red Velvet Cake", category: "Dessert", price: 11.00, emoji: "🍰", description: "Moist cocoa-red sponge finished with tangy cream cheese frosting." },
        { id: 98, name: "Mango Sticky Rice", category: "Dessert", price: 10.00, emoji: "🥭", description: "Sweet coconut sticky rice served with ripe mango and sesame." },
        { id: 99, name: "Banana Caramel Waffles", category: "Dessert", price: 12.00, emoji: "🧇", description: "Warm golden waffles with banana slices and buttery caramel." },
        { id: 100, name: "Chocolate Chip Cookie Skillet", category: "Dessert", price: 12.00, emoji: "🍪", description: "A warm, gooey chocolate chip cookie baked to share and served in its skillet." }
    ].map(function (item) {
        item.image = item.id >= 88 && item.id <= 100
            ? "assets/menu/dessert-" + String(item.id).padStart(3, "0") + ".png"
            : [6, 7, 8].includes(item.id) || (item.id >= 71 && item.id <= 87)
                ? "assets/menu/drink-" + String(item.id).padStart(3, "0") + ".png"
                : item.id === 1
                    ? "assets/royal-classic.png"
                    : item.id === 2
                        ? "assets/golden-crown.png"
                        : item.id === 4
                            ? "assets/crown-chicken.png"
                            : item.id === 9
                                ? "assets/smoky-bbq-bacon-stack.png"
                                : item.id === 10
                                    ? "assets/crispy-pepper-jack-chicken.png"
                                    : item.id === 11
                                        ? "assets/spicy-jalapeno-crown.png"
                                        : item.id >= 12 && item.id <= 45
                                            ? "assets/menu/photo-" + String(item.id).padStart(3, "0") + ".png"
                                            : [3, 5, 46, 47, 48, 49, 50, 51, 52, 53].includes(item.id) || (item.id >= 54 && item.id <= 70)
                                                ? "assets/menu/photo-" + String(item.id).padStart(3, "0") + ".png"
                                                : "assets/menu/item-" + String(item.id).padStart(3, "0") + ".svg";
        return item;
    });

    const REWARD_IMAGES = {
        "RW-005": "assets/rewards/crown-tumbler.png",
        "RW-006": "assets/rewards/royal-crown-cap.png",
        "RW-007": "assets/rewards/kingdom-tote-bag.png",
        "RW-008": "assets/rewards/golden-crown-hoodie.png"
    };

    /* Customisation add-ons. "categories" says which menu categories can take
       the add-on, "max" is how many of it one item may have. Price 0 = free. */
    const ADDONS = [
        { id: "cheese",   name: "Extra Cheese Slice",   price: 2.00, max: 3, categories: ["Burger"] },
        { id: "patty",    name: "Extra Patty",          price: 6.00, max: 2, categories: ["Burger"] },
        { id: "bacon",    name: "Crispy Bacon",         price: 3.50, max: 2, categories: ["Burger"] },
        { id: "egg",      name: "Fried Egg",            price: 2.00, max: 2, categories: ["Burger"] },
        { id: "pickles",  name: "Extra Pickles",        price: 1.00, max: 2, categories: ["Burger"] },
        { id: "royal",    name: "Extra Royal Sauce",    price: 1.00, max: 3, categories: ["Burger", "Side"] },
        { id: "spicy",    name: "Spicy Mayo Sauce",     price: 1.00, max: 3, categories: ["Burger", "Side"] },
        { id: "bbq",      name: "Smoky BBQ Sauce",      price: 1.00, max: 3, categories: ["Burger", "Side"] },
        { id: "cheesedip",name: "Cheese Dip",           price: 2.00, max: 2, categories: ["Side"] },
        { id: "seasoning",name: "Extra Seasoning",      price: 0.00, max: 1, categories: ["Side"] },
        { id: "large",    name: "Upsize to Large",      price: 2.00, max: 1, categories: ["Drink"] },
        { id: "ice",      name: "Extra Ice",            price: 0.00, max: 1, categories: ["Drink"] },
        { id: "pearls",   name: "Brown Sugar Pearls",   price: 2.50, max: 2, categories: ["Drink"] },
        { id: "cream",    name: "Whipped Cream",        price: 1.50, max: 2, categories: ["Drink"] },
        { id: "shot",     name: "Extra Flavour Shot",   price: 1.50, max: 2, categories: ["Drink"] }
    ];

    /* ------------------------------------------------------------------
       2. LOW-LEVEL STORAGE HELPERS
    ------------------------------------------------------------------ */
    const memory = {};   // fallback if the browser blocks localStorage

    function read(key, fallback) {
        try {
            const raw = localStorage.getItem("bk_" + key);
            return raw === null ? fallback : JSON.parse(raw);
        } catch (e) {
            return Object.prototype.hasOwnProperty.call(memory, key) ? JSON.parse(memory[key]) : fallback;
        }
    }

    function write(key, value) {
        const json = JSON.stringify(value);
        memory[key] = json;
        try { localStorage.setItem("bk_" + key, json); } catch (e) { /* storage blocked */ }
    }

    function collection(name) {
        return {
            all: () => read(name, []),
            saveAll: list => write(name, list),
            byId: id => read(name, []).find(x => x.id === id) || null
        };
    }

    function nextId(name, prefix, width) {
        const counters = read("counters", {});
        counters[name] = (counters[name] || 0) + 1;
        write("counters", counters);
        return prefix + String(counters[name]).padStart(width, "0");
    }

    function nextPaymentMethodId(userList) {
        let id;
        do {
            id = "PM-" + String(nextId("paymentMethod", "", 3)).padStart(3, "0");
        } while (userList.some(account => (Array.isArray(account.paymentMethods) ? account.paymentMethods : []).some(method => method.id === id)));
        return id;
    }

    /* ------------------------------------------------------------------
       3. SMALL UTILITIES (money, dates, validation)
    ------------------------------------------------------------------ */
    const toCents = n => Math.round(Number(n) * 100);
    const fromCents = c => c / 100;
    const money = n => "RM " + Number(n).toFixed(2);
    const pad = n => String(n).padStart(2, "0");

    function today() {
        const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: RULES.storeTimeZone, year: "numeric", month: "2-digit", day: "2-digit"
        }).formatToParts(new Date());
        const value = {};
        parts.forEach(part => { value[part.type] = part.value; });
        return value.year + "-" + value.month + "-" + value.day;
    }

    function addDays(dateStr, n) {
        const p = dateStr.split("-").map(Number);
        const d = new Date(p[0], p[1] - 1, p[2] + n);
        return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    }

    function daysBetween(a, b) {
        const pa = a.split("-").map(Number), pb = b.split("-").map(Number);
        return Math.round((new Date(pb[0], pb[1] - 1, pb[2]) - new Date(pa[0], pa[1] - 1, pa[2])) / 86400000);
    }

    const nowISO = () => new Date().toISOString();
    const daysAgoISO = n => new Date(Date.now() - n * 86400000).toISOString();
    const transactionKey = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
        const r = Math.random() * 16 | 0;
        return (c === "x" ? r : (r & 3 | 8)).toString(16);
    });

    function formatDate(value) {
        if (!value) return "-";
        const isDate = value.length === 10;
        const d = new Date(isDate ? value + "T00:00:00Z" : value);
        return d.toLocaleDateString("en-MY", {
            day: "2-digit", month: "short", year: "numeric",
            timeZone: isDate ? "UTC" : RULES.storeTimeZone
        });
    }

    function formatDateTime(value) {
        if (!value) return "-";
        return new Date(value).toLocaleString("en-MY", {
            day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
            timeZone: RULES.storeTimeZone
        });
    }

    const V = {
        isInt: v => /^-?\d+$/.test(String(v).trim()),
        isMoney: v => /^\d+(\.\d{1,2})?$/.test(String(v).trim()),
        isEmail: v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v)) && String(v).length <= 80,
        normPhone: v => String(v).replace(/[\s-]/g, ""),
        isPhoneMY: v => /^(\+?60|0)1[0-46-9]\d{7,8}$/.test(V.normPhone(v)),
        isDate: function (s) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
            const p = s.split("-").map(Number);
            const d = new Date(p[0], p[1] - 1, p[2]);
            return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
        },
        isSpam: s => /(.)\1{9,}/.test(s) || !/[A-Za-zÀ-ɏ一-鿿]{3}/.test(s)
    };

    /* Small non-cryptographic hash. DEMO ONLY: a real system must hash
       passwords on the server (e.g. ASP.NET Identity / bcrypt). */
    function hashPassword(str) {
        let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
        const s = "bk|" + str;
        for (let i = 0, ch; i < s.length; i++) {
            ch = s.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
    }

    const menuItem = id => MENU.find(m => m.id === Number(id)) || null;

    /* ------------------------------------------------------------------
       3b. ADD-ONS (customise an item: extra sauce, bigger drink, ...)
           A line's add-ons are stored as [{ id, qty }], sorted by id.
    ------------------------------------------------------------------ */
    const addons = {
        all: () => ADDONS,
        byId: id => ADDONS.find(a => a.id === id) || null,
        forItem: itemId => {
            const it = menuItem(itemId);
            return it ? ADDONS.filter(a => a.categories.includes(it.category)) : [];
        },

        /* Validate + tidy a list of { id, qty }. Returns { ok, list } or { ok:false, error } */
        normalize(itemId, raw) {
            const allowed = addons.forItem(itemId);
            const merged = {};
            for (const r of (Array.isArray(raw) ? raw : [])) {
                const a = allowed.find(x => x.id === (r && r.id));
                if (!a) return { ok: false, error: "That add-on is not available for this item." };
                const q = Number(r.qty);
                if (!Number.isInteger(q) || q < 0) return { ok: false, error: "Add-on quantities must be whole numbers." };
                if (q === 0) continue;
                merged[a.id] = (merged[a.id] || 0) + q;
                if (merged[a.id] > a.max) return { ok: false, error: "You can add at most " + a.max + " x " + a.name + " per item." };
            }
            const list = Object.keys(merged).sort().map(id => ({ id, qty: merged[id] }));
            return { ok: true, list };
        },

        /* price of the add-ons for ONE unit of the item, in cents */
        unitCents: list => (list || []).reduce((s, x) => { const a = addons.byId(x.id); return s + (a ? toCents(a.price) * x.qty : 0); }, 0),

        /* human readable: "2 x Extra Royal Sauce, Extra Cheese Slice" */
        describe: list => (list || []).map(x => { const a = addons.byId(x.id); return a ? (x.qty > 1 ? x.qty + " × " : "") + a.name : ""; }).filter(Boolean).join(", "),

        /* identity of a cart line: same item + same add-ons = same line */
        keyOf: (itemId, list) => Number(itemId) + ((list && list.length) ? "|" + list.map(x => x.id + ":" + x.qty).join(",") : "")
    };

    /* ------------------------------------------------------------------
       4. USERS & SESSION
    ------------------------------------------------------------------ */
    const users = {
        all() {
            const list = read("users", []);
            let changed = false;
            list.forEach(function (user) {
                if (Object.prototype.hasOwnProperty.call(user, "recoveryHash")) {
                    delete user.recoveryHash;
                    changed = true;
                }
            });
            if (changed) write("users", list);
            return list;
        },
        byId: id => users.all().find(u => u.id === id) || null,
        byEmail: email => users.all().find(u => u.email.toLowerCase() === String(email).trim().toLowerCase()) || null,
        customers: () => users.all().filter(u => u.role === "customer"),

        current() {
            const s = read("session", null);
            if (!s) return null;
            const user = users.byId(s.userId);
            if (!user || user.blocked === true || user.active === false) {
                write("session", null);
                return null;
            }
            return user;
        },

        validatePassword(pw, errors, field) {
            if (!pw) errors[field] = "Password is required.";
            else if (pw.length < 8 || pw.length > 64) errors[field] = "Password must be 8 to 64 characters.";
            else if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw)) errors[field] = "Password needs an uppercase letter, a lowercase letter and a number.";
        },

        validateProfile(d, errors, selfId) {
            const name = String(d.name || "").trim();
            if (!name) errors.name = "Full name is required.";
            else if (name.length < 2 || name.length > 50) errors.name = "Name must be 2 to 50 characters.";
            else if (!/^[\p{L}][\p{L} .'-]*$/u.test(name)) errors.name = "Name may only contain letters, spaces, . ' and -";

            const phone = String(d.phone || "").trim();
            if (!phone) errors.phone = "Phone number is required.";
            else if (!V.isPhoneMY(phone)) errors.phone = "Enter a valid Malaysian mobile number, e.g. 012-3456789.";
        },

        validateAddress(d, errors) {
            const label = String(d.label || "").trim();
            if (!label) errors.label = "Address label is required.";
            else if (label.length > 30) errors.label = "Address label must be 30 characters or fewer.";

            const address = String(d.address || "").trim();
            if (!address) errors.address = "Delivery address is required.";
            else if (address.length < 10 || address.length > 200) errors.address = "Delivery address must be 10 to 200 characters.";
        },

        validateRegistration(d) {
            const errors = {};
            users.validateProfile(d, errors);
            users.validateAddress(d, errors);
            const email = String(d.email || "").trim().toLowerCase();
            if (!email) errors.email = "Email is required.";
            else if (!V.isEmail(email)) errors.email = "Enter a valid email address.";
            else if (users.byEmail(email)) errors.email = "This email is already registered. Please log in.";
            users.validatePassword(d.password || "", errors, "password");
            if (!errors.password && d.password !== d.confirm) errors.confirm = "Passwords do not match.";
            return errors;
        },

        register(d) {
            const errors = users.validateRegistration(d);
            if (Object.keys(errors).length) return { ok: false, errors };
            const email = String(d.email || "").trim().toLowerCase();

            const user = {
                id: nextId("user", "U-", 3),
                name: String(d.name).trim(),
                email,
                phone: V.normPhone(d.phone),
                passHash: hashPassword(d.password),
                role: "customer",
                active: true,
                addresses: [{
                    id: "A-" + String(nextId("address", "", 3)).padStart(3, "0"),
                    label: String(d.label || "Home").trim(),
                    address: String(d.address).trim(),
                    isDefault: true
                }],
                createdAt: nowISO()
            };
            const list = users.all();
            list.push(user);
            write("users", list);
            points.add(user.id, RULES.welcomeBonus, "WELCOME", "Welcome bonus for joining the Kingdom", user.id);
            write("session", { userId: user.id });
            return { ok: true, user };
        },

        login(email, password) {
            const errors = {};
            email = String(email || "").trim().toLowerCase();
            if (!email) errors.email = "Email is required.";
            else if (!V.isEmail(email)) errors.email = "Enter a valid email address.";
            if (!password) errors.password = "Password is required.";
            if (Object.keys(errors).length) return { ok: false, errors };

            const fails = read("loginFails", {});
            const rec = fails[email] || { count: 0, lockedUntil: 0 };
            if (rec.lockedUntil > Date.now()) {
                const secs = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
                return { ok: false, errors: { form: "Sign-in temporarily locked after too many failed attempts. Please try again in " + secs + " seconds." } };
            }

            const user = users.byEmail(email);
            if (user && user.blocked === true && user.passHash === hashPassword(password)) {
                return { ok: false, errors: { form: "This account has been blocked. Please contact Burger Kingdom administration." } };
            }
            if (!user || user.passHash !== hashPassword(password) || user.active === false) {
                rec.count += 1;
                const locked = rec.count >= 5;
                if (locked) { rec.lockedUntil = Date.now() + 60000; rec.count = 0; }
                fails[email] = rec;
                write("loginFails", fails);
                return {
                    ok: false,
                    errors: {
                        form: locked
                            ? "Sign-in temporarily locked after too many failed attempts. Please try again in 60 seconds."
                            : "Incorrect email or password."
                    }
                };
            }
            delete fails[email];
            write("loginFails", fails);
            const userList = users.all();
            const authenticatedUser = userList.find(function (record) { return record.id === user.id; });
            authenticatedUser.lastLoginAt = nowISO();
            write("users", userList);
            write("session", { userId: authenticatedUser.id });
            return { ok: true, user: authenticatedUser };
        },

        logout() { write("session", null); },

        blockAccount(actorId, targetId) {
            const list = users.all();
            const actor = list.find(x => x.id === actorId);
            const target = list.find(x => x.id === targetId);
            if (!actor || !target) return { ok: false, error: "Account not found." };
            if (actor.role !== "admin" && actor.role !== "staff") return { ok: false, error: "You do not have permission to block accounts." };
            if (actor.id === target.id) return { ok: false, error: "You cannot block your own account." };
            if (target.role === "admin") return { ok: false, error: "Administrator accounts cannot be blocked here." };
            if (actor.role === "staff" && target.role !== "customer") return { ok: false, error: "Staff can only block customer accounts." };
            if (!['customer', 'staff'].includes(target.role)) return { ok: false, error: "This account cannot be blocked." };
            if (target.blocked === true) return { ok: false, error: "This account is already blocked." };
            target.blocked = true;
            target.blockedAt = nowISO();
            target.blockedBy = actor.id;
            write("users", list);
            return { ok: true };
        },

        unblockAccount(actorId, targetId) {
            const list = users.all();
            const actor = list.find(x => x.id === actorId);
            const target = list.find(x => x.id === targetId);
            if (!actor || !target) return { ok: false, error: "Account not found." };
            if (actor.role !== "admin" && actor.role !== "staff") return { ok: false, error: "You do not have permission to unblock accounts." };
            if (target.role === "admin") return { ok: false, error: "Administrator accounts cannot be changed here." };
            if (actor.role === "staff" && target.role !== "customer") return { ok: false, error: "Staff can only unblock customer accounts." };
            if (!['customer', 'staff'].includes(target.role)) return { ok: false, error: "This account cannot be changed." };
            if (target.blocked !== true) return { ok: false, error: "This account is not blocked." };
            target.blocked = false;
            target.unblockedAt = nowISO();
            target.unblockedBy = actor.id;
            write("users", list);
            return { ok: true };
        },

        updateProfile(userId, d) {
            const errors = {};
            users.validateProfile(d, errors);
            if (Object.keys(errors).length) return { ok: false, errors };
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.name = String(d.name).trim();
            u.phone = V.normPhone(d.phone);
            write("users", list);
            return { ok: true, user: u };
        },

        validatePasswordChange(userId, d) {
            const errors = {};
            const u = users.byId(userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            if (!d.current) errors.current = "Enter your current password.";
            else if (u.passHash !== hashPassword(d.current)) errors.current = "Current password is incorrect.";
            users.validatePassword(d.next || "", errors, "next");
            if (!errors.next && d.next === d.current) errors.next = "New password must be different from the current one.";
            if (!errors.next && d.next !== d.confirm) errors.confirm = "Passwords do not match.";
            return { ok: Object.keys(errors).length === 0, errors };
        },

        changePassword(userId, d) {
            const validation = users.validatePasswordChange(userId, d);
            if (!validation.ok) return validation;
            const list = users.all();
            const u = list.find(x => x.id === userId);
            u.passHash = hashPassword(d.next);
            write("users", list);
            return { ok: true };
        },

        validatePasswordReset(d) {
            const errors = {};
            const email = String(d.email || "").trim().toLowerCase();
            if (!email) errors.email = "Email is required.";
            else if (!V.isEmail(email)) errors.email = "Enter a valid email address.";
            if (!/^\d{6}$/.test(String(d.otp || "").trim())) errors.otp = "Enter the 6-digit one-time code.";
            users.validatePassword(d.next || "", errors, "next");
            if (!errors.next && d.next !== d.confirm) errors.confirm = "Passwords do not match.";
            return { ok: Object.keys(errors).length === 0, errors };
        },

        syncPasswordAfterReset(email, password, account) {
            email = String(email || "").trim().toLowerCase();
            if (!account || String(account.email || "").trim().toLowerCase() !== email || !account.name) {
                return { ok: false, errors: { form: "The server reset succeeded, but this browser could not refresh the account. Please contact support." } };
            }
            const list = users.all();
            let user = list.find(x => x.email.toLowerCase() === email);
            if (user && user.role !== "customer") {
                return { ok: false, errors: { form: "The server reset succeeded, but this browser account could not be refreshed. Please contact support." } };
            }
            if (!user) {
                let id = String(account.id || "");
                if (!id || list.some(x => x.id === id)) id = nextId("user", "U-", 3);
                user = {
                    id,
                    name: String(account.name),
                    email,
                    phone: String(account.phone || ""),
                    passHash: hashPassword(password),
                    role: "customer",
                    active: true,
                    addresses: [],
                    createdAt: account.createdAt || nowISO()
                };
                list.push(user);
            } else {
                user.passHash = hashPassword(password);
                user.active = true;
            }
            write("users", list);
            const loginFails = read("loginFails", {});
            delete loginFails[email];
            write("loginFails", loginFails);
            return { ok: true };
        },

        addAddress(userId, d) {
            const errors = {};
            users.validateAddress(d, errors);
            if (Object.keys(errors).length) return { ok: false, errors };
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.addresses = Array.isArray(u.addresses) ? u.addresses : [];
            const address = {
                id: "A-" + String(nextId("address", "", 3)).padStart(3, "0"),
                label: String(d.label).trim(),
                address: String(d.address).trim(),
                isDefault: u.addresses.length === 0
            };
            u.addresses.push(address);
            write("users", list);
            return { ok: true, address };
        },

        updateAddress(userId, addressId, d) {
            const errors = {};
            users.validateAddress(d, errors);
            if (Object.keys(errors).length) return { ok: false, errors };
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.addresses = Array.isArray(u.addresses) ? u.addresses : [];
            const address = u.addresses.find(a => a.id === addressId);
            if (!address) return { ok: false, errors: { form: "Saved address not found." } };
            address.label = String(d.label).trim();
            address.address = String(d.address).trim();
            write("users", list);
            return { ok: true, address };
        },

        setDefaultAddress(userId, addressId) {
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.addresses = Array.isArray(u.addresses) ? u.addresses : [];
            const address = u.addresses.find(a => a.id === addressId);
            if (!address) return { ok: false, errors: { form: "Saved address not found." } };
            u.addresses.forEach(a => { a.isDefault = a.id === addressId; });
            write("users", list);
            return { ok: true, address };
        },

        deleteAddress(userId, addressId) {
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.addresses = Array.isArray(u.addresses) ? u.addresses : [];
            if (!u.addresses.some(a => a.id === addressId)) return { ok: false, errors: { form: "Saved address not found." } };
            if (u.addresses.length <= 1) return { ok: false, errors: { form: "Keep at least one delivery address." } };
            const wasDefault = u.addresses.find(a => a.id === addressId).isDefault;
            u.addresses = u.addresses.filter(a => a.id !== addressId);
            if (wasDefault) u.addresses[0].isDefault = true;
            write("users", list);
            return { ok: true };
        },

        deactivate(userId) {
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.active = false;
            u.deactivatedAt = nowISO();
            write("users", list);
            write("session", null);
            return { ok: true };
        },

        paymentMethods(userId) {
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u || !Array.isArray(u.paymentMethods)) return [];
            const seenIds = new Set();
            let changed = false;
            u.paymentMethods.forEach(method => {
                if (!method.id || seenIds.has(method.id)) {
                    method.id = nextPaymentMethodId(list);
                    changed = true;
                }
                seenIds.add(method.id);
            });
            if (changed) write("users", list);
            return u.paymentMethods;
        },

        addPaymentMethod(userId, d) {
            const errors = {};
            if (!["CARD", "EWALLET"].includes(d.type)) errors.type = "Choose a valid saved payment method.";
            const label = String(d.label || "").trim();
            if (!label || label.length > 30) errors.label = "Payment method name must be 1 to 30 characters.";
            if (d.type === "CARD") {
                const digits = String(d.cardNumber || "").replace(/\D/g, "");
                if (!/^\d{13,19}$/.test(digits)) errors.cardNumber = "Enter a valid card number.";
            }
            if (d.type === "EWALLET" && String(d.account || "").trim().length < 3) errors.account = "Enter a valid e-wallet account.";
            if (Object.keys(errors).length) return { ok: false, errors };

            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.paymentMethods = Array.isArray(u.paymentMethods) ? u.paymentMethods : [];
            const digits = String(d.cardNumber || "").replace(/\D/g, "");
            const method = {
                id: nextPaymentMethodId(list),
                type: d.type,
                label: label,
                account: d.type === "CARD" ? "**** **** **** " + digits.slice(-4) : String(d.account).trim(),
                isDefault: u.paymentMethods.length === 0,
                createdAt: nowISO()
            };
            u.paymentMethods.push(method);
            write("users", list);
            return { ok: true, method };
        },

        setDefaultPaymentMethod(userId, methodId) {
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.paymentMethods = Array.isArray(u.paymentMethods) ? u.paymentMethods : [];
            if (!u.paymentMethods.some(m => m.id === methodId)) return { ok: false, errors: { form: "Payment method not found." } };
            u.paymentMethods.forEach(m => { m.isDefault = m.id === methodId; });
            write("users", list);
            return { ok: true };
        },

        updatePaymentMethod(userId, methodId, d) {
            const label = String(d.label || "").trim();
            if (!label || label.length > 30) return { ok: false, errors: { label: "Payment method name must be 1 to 30 characters." } };
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.paymentMethods = Array.isArray(u.paymentMethods) ? u.paymentMethods : [];
            const method = u.paymentMethods.find(m => m.id === methodId);
            if (!method) return { ok: false, errors: { form: "Payment method not found." } };
            method.label = label;
            write("users", list);
            return { ok: true, method };
        },

        removePaymentMethod(userId, methodId) {
            const list = users.all();
            const u = list.find(x => x.id === userId);
            if (!u) return { ok: false, errors: { form: "Account not found." } };
            u.paymentMethods = Array.isArray(u.paymentMethods) ? u.paymentMethods : [];
            const method = u.paymentMethods.find(m => m.id === methodId);
            if (!method) return { ok: false, errors: { form: "Payment method not found." } };
            u.paymentMethods = u.paymentMethods.filter(m => m.id !== methodId);
            if (method.isDefault && u.paymentMethods.length) u.paymentMethods[0].isDefault = true;
            write("users", list);
            return { ok: true };
        }
    };

    /* ------------------------------------------------------------------
       5. POINTS LEDGER  (shared by Orders, Feedback and Rewards)
    ------------------------------------------------------------------ */
    const points = {
        ledger: userId => read("ledger", []).filter(e => e.userId === userId),
        balance: userId => points.ledger(userId).reduce((s, e) => s + e.delta, 0),
        lifetime: userId => points.ledger(userId)
            .filter(e => e.delta > 0 && e.type !== "REFUND")
            .reduce((s, e) => s + e.delta, 0),

        tierFor: lifetime => TIERS.slice().reverse().find(t => lifetime >= t.min) || TIERS[0],
        tierOf: userId => points.tierFor(points.lifetime(userId)),
        nextTier: userId => {
            const life = points.lifetime(userId);
            return TIERS.find(t => t.min > life) || null;
        },
        tierRank: key => TIERS.findIndex(t => t.key === key),

        add(userId, delta, type, note, ref) {
            if (!Number.isInteger(delta) || delta === 0) return { ok: false, error: "Points must be a non-zero whole number." };
            if (!users.byId(userId)) return { ok: false, error: "Customer account not found." };
            if (delta < 0 && points.balance(userId) + delta < 0) return { ok: false, error: "Not enough points." };
            const all = read("ledger", []);
            const entry = { id: nextId("ledger", "L-", 5), userId, delta, type, note, ref: ref || null, date: nowISO() };
            all.push(entry);
            write("ledger", all);
            return { ok: true, entry };
        }
    };

    /* ------------------------------------------------------------------
       6. PROMOTIONS (data access only; CRUD + validation is promotions.js)
    ------------------------------------------------------------------ */
    const promotions = Object.assign(collection("promotions"), {
        state(p, on) {
            on = on || today();
            if (p.status === "DRAFT") return "DRAFT";
            if (p.status === "ARCHIVED") return "ARCHIVED";
            if (p.status === "INACTIVE") return "INACTIVE";
            if (p.status !== "ACTIVE") return "INACTIVE";
            if (on < p.startDate) return "SCHEDULED";
            if (on > p.endDate) return "EXPIRED";
            if (p.usageLimit > 0 && p.timesUsed >= p.usageLimit) return "LIMIT_REACHED";
            return "ACTIVE";
        },

        regularCents(p) {
            if (p.type === "ITEM") {
                const item = menuItem(p.itemId);
                return item ? toCents(item.price) : 0;
            }
            return (Array.isArray(p.components) ? p.components : []).reduce((s, c) => {
                const item = menuItem(c.itemId);
                return s + (item ? toCents(item.price) * (Number(c.qty) || 0) : 0);
            }, 0);
        },

        /* promo price of ONE application (one item, or one full set) */
        priceCents(p) {
            if (p.type === "COMBO") return Number.isFinite(Number(p.bundlePrice)) ? toCents(p.bundlePrice) : 0;
            const item = menuItem(p.itemId);
            if (!item) return 0;
            const reg = toCents(item.price);
            if (p.discountMode === "PERCENT") return Math.round(reg * (100 - p.discountValue) / 100);
            return Number.isFinite(Number(p.discountValue)) ? toCents(p.discountValue) : 0;
        },

        summary(p) {
            const reg = promotions.regularCents(p), now = promotions.priceCents(p);
            return {
                regular: fromCents(reg),
                price: fromCents(now),
                save: fromCents(Math.max(0, reg - now)),
                percent: reg > 0 ? Math.round((reg - now) * 100 / reg) : 0
            };
        },

        itemsText(p) {
            if (p.type === "ITEM") {
                const item = menuItem(p.itemId);
                return item ? item.name : "No item selected";
            }
            const components = Array.isArray(p.components) ? p.components : [];
            return components.map(c => {
                const item = menuItem(c.itemId);
                return item ? (c.qty || 1) + " x " + item.name : "";
            }).filter(Boolean).join(" + ") || "No items selected";
        },

        /* Best automatic (no-code) offer for one menu item - used by Menu page */
        bestForItem(itemId) {
            const reg = toCents(menuItem(itemId).price);
            let best = null;
            promotions.all().forEach(p => {
                if (p.type !== "ITEM" || p.itemId !== Number(itemId) || p.code) return;
                if (promotions.state(p) !== "ACTIVE") return;
                const unit = promotions.priceCents(p);
                if (unit < reg && (!best || unit < best.unitCents)) best = { promo: p, unitCents: unit };
            });
            return best ? { promo: best.promo, price: fromCents(best.unitCents), percent: Math.round((reg - best.unitCents) * 100 / reg) } : null;
        }
    });

    /* ------------------------------------------------------------------
       7. REWARDS & REDEMPTIONS (data access; CRUD is rewards.js)
    ------------------------------------------------------------------ */
    const rewards = collection("rewards");
    const redemptions = Object.assign(collection("redemptions"), {
        state(r) {
            if (r.status === "ACTIVE" && today() > r.expiresOn) return "EXPIRED";
            return r.status;
        },
        activeFor: userId => redemptions.all().filter(r => r.userId === userId && redemptions.state(r) === "ACTIVE")
    });

    const feedback = collection("feedback");

    /* ------------------------------------------------------------------
       8. CART
    ------------------------------------------------------------------ */
    const cart = {
        get() {
            const c = read("cart", null);
            const lines = c && Array.isArray(c.lines) ? c.lines : [];
            /* carts saved before add-ons existed have no addons/key: fill them in */
            lines.forEach(l => { l.addons = Array.isArray(l.addons) ? l.addons : []; l.key = addons.keyOf(l.itemId, l.addons); });
            return {
                lines,
                codes: c && Array.isArray(c.codes) ? c.codes : [],
                voucherIds: c && Array.isArray(c.voucherIds) ? c.voucherIds : []
            };
        },
        save(c) {
            write("cart", c);
            window.dispatchEvent(new Event("bk:cart"));
        },
        count: () => cart.get().lines.reduce((s, l) => s + l.qty, 0),
        qtyOfItem: (c, itemId) => c.lines.filter(l => l.itemId === itemId).reduce((s, l) => s + l.qty, 0),

        add(itemId, qty, addonList) {
            itemId = Number(itemId);
            qty = qty === undefined ? 1 : Number(qty);
            const item = menuItem(itemId);
            if (!item) return { ok: false, error: "This item is no longer on our menu." };
            if (!Number.isInteger(qty) || qty < 1) return { ok: false, error: "Quantity must be a whole number of at least 1." };
            if (item.stock !== null && item.stock !== undefined && Number.isFinite(Number(item.stock))) {
                const inCart = cart.qtyOfItem(cart.get(), itemId);
                if (inCart + qty > Number(item.stock)) {
                    return { ok: false, error: Number(item.stock) > inCart
                        ? "Only " + (Number(item.stock) - inCart) + " of this item are available."
                        : "This item is sold out right now." };
                }
            }
            const norm = addons.normalize(itemId, addonList || []);
            if (!norm.ok) return norm;
            const c = cart.get();
            if (cart.qtyOfItem(c, itemId) + qty > RULES.maxQtyPerItem) return { ok: false, error: "You can order at most " + RULES.maxQtyPerItem + " of the same item." };
            const key = addons.keyOf(itemId, norm.list);
            const line = c.lines.find(l => l.key === key);
            if (line) line.qty += qty; else c.lines.push({ itemId, qty, addons: norm.list, key });
            cart.save(c);
            return { ok: true };
        },

        /* lineKey identifies the line (item + add-ons) */
        setQty(lineKey, qty) {
            qty = Number(qty);
            if (!Number.isInteger(qty)) return { ok: false, error: "Quantity must be a whole number." };
            const c = cart.get();
            const line = c.lines.find(l => l.key === String(lineKey));
            if (!line) return { ok: true };
            if (qty < 1) c.lines = c.lines.filter(l => l !== line);
            else {
                if (cart.qtyOfItem(c, line.itemId) - line.qty + qty > RULES.maxQtyPerItem) return { ok: false, error: "You can order at most " + RULES.maxQtyPerItem + " of the same item." };
                const item = menuItem(line.itemId);
                const otherQty = cart.qtyOfItem(c, line.itemId) - line.qty;
                if (item && item.stock !== null && item.stock !== undefined && Number.isFinite(Number(item.stock)) &&
                    otherQty + qty > Number(item.stock)) {
                    return { ok: false, error: Number(item.stock) > otherQty
                        ? "Only " + (Number(item.stock) - otherQty) + " of this item are available."
                        : "This item is sold out right now." };
                }
                line.qty = qty;
            }
            cart.save(c);
            return { ok: true };
        },

        /* change the add-ons of an existing line (merges with an identical line if there is one) */
        setAddons(lineKey, addonList) {
            const c = cart.get();
            const line = c.lines.find(l => l.key === String(lineKey));
            if (!line) return { ok: false, error: "That item is no longer in your cart." };
            const norm = addons.normalize(line.itemId, addonList || []);
            if (!norm.ok) return norm;
            const newKey = addons.keyOf(line.itemId, norm.list);
            const twin = c.lines.find(l => l.key === newKey && l !== line);
            if (twin) { twin.qty += line.qty; c.lines = c.lines.filter(l => l !== line); }
            else { line.addons = norm.list; line.key = newKey; }
            if (cart.qtyOfItem(c, line.itemId) > RULES.maxQtyPerItem) return { ok: false, error: "You can order at most " + RULES.maxQtyPerItem + " of the same item." };
            cart.save(c);
            return { ok: true };
        },

        remove(lineKey) { return cart.setQty(lineKey, 0); },
        clear() { cart.save({ lines: [], codes: [], voucherIds: [] }); },

        addCode(raw) {
            const code = String(raw || "").trim().toUpperCase();
            if (!code) return { ok: false, error: "Enter a promo code first." };
            if (!/^[A-Z0-9]{4,12}$/.test(code)) return { ok: false, error: "Promo codes are 4 to 12 letters or numbers." };
            const matches = promotions.all().filter(p => p.code === code);
            if (!matches.length) return { ok: false, error: "Sorry, \"" + code + "\" is not a valid promo code." };
            const c = cart.get();
            if (c.codes.includes(code)) return { ok: false, error: "Code " + code + " is already applied." };
            const live = matches.find(p => promotions.state(p) === "ACTIVE");
            if (!live) {
                const st = promotions.state(matches[0]);
                const why = {
                    SCHEDULED: "starts on " + formatDate(matches[0].startDate),
                    EXPIRED: "has expired",
                    LIMIT_REACHED: "has been fully redeemed",
                    INACTIVE: "is not available right now"
                }[st];
                return { ok: false, error: "Code " + code + " " + why + "." };
            }
            c.codes.push(code);
            cart.save(c);
            return { ok: true, promo: live };
        },

        removeCode(code) {
            const c = cart.get();
            c.codes = c.codes.filter(x => x !== code);
            cart.save(c);
        },

        setVoucher(id, on) {
            const c = cart.get();
            c.voucherIds = c.voucherIds.filter(x => x !== id);
            if (on) c.voucherIds.push(id);
            cart.save(c);
        }
    };

    /* ------------------------------------------------------------------
       9. PRICING ENGINE
          1) Combo sets are applied first (biggest saving first, as many
             times as the cart allows), consuming their items.
          2) Item discounts apply to the remaining units (best one wins).
          3) Reward vouchers add free items.
          Offers that need a code only apply when the code is in the cart.
    ------------------------------------------------------------------ */
    const pricing = {
        compute(c, userId) {
            const avail = {};
            const lines = [];
            let subtotalC = 0;

            c.lines.forEach(l => {
                const it = menuItem(l.itemId);
                if (!it) return;
                avail[it.id] = (avail[it.id] || 0) + l.qty;
                /* add-ons are charged on top of the item price and are never discounted */
                const addonList = (l.addons || []).filter(x => addons.byId(x.id));
                const addonC = addons.unitCents(addonList);
                lines.push({
                    key: l.key || addons.keyOf(it.id, addonList), itemId: it.id, name: it.name, description: it.description, image: it.image, emoji: it.emoji, qty: l.qty,
                    basePrice: it.price, addons: addonList, addonText: addons.describe(addonList), addonUnit: fromCents(addonC),
                    unitPrice: fromCents(toCents(it.price) + addonC), lineTotal: fromCents((toCents(it.price) + addonC) * l.qty)
                });
                subtotalC += (toCents(it.price) + addonC) * l.qty;
            });

            const usable = promotions.all().filter(p =>
                promotions.state(p) === "ACTIVE" && (!p.code || c.codes.includes(p.code)));

            const discounts = [];
            let discountC = 0;

            usable.filter(p => p.type === "COMBO")
                .map(p => ({ p, saveC: promotions.regularCents(p) - promotions.priceCents(p) }))
                .filter(x => x.saveC > 0)
                .sort((a, b) => b.saveC - a.saveC)
                .forEach(x => {
                    let times = Infinity;
                    x.p.components.forEach(cp => { times = Math.min(times, Math.floor((avail[cp.itemId] || 0) / cp.qty)); });
                    if (!isFinite(times) || times < 1) return;
                    x.p.components.forEach(cp => { avail[cp.itemId] -= cp.qty * times; });
                    discounts.push({ promoId: x.p.id, name: x.p.name, kind: "COMBO", times, amount: fromCents(x.saveC * times) });
                    discountC += x.saveC * times;
                });

            Object.keys(avail).forEach(key => {
                const left = avail[key];
                if (left < 1) return;
                const id = Number(key);
                const reg = toCents(menuItem(id).price);
                let best = null;
                usable.filter(p => p.type === "ITEM" && p.itemId === id).forEach(p => {
                    const unit = promotions.priceCents(p);
                    if (unit < reg && (!best || unit < best.unit)) best = { p, unit };
                });
                if (best) {
                    discounts.push({ promoId: best.p.id, name: best.p.name, kind: "ITEM", times: left, amount: fromCents((reg - best.unit) * left) });
                    discountC += (reg - best.unit) * left;
                }
            });

            /* status of each entered code (valid? did it actually apply?) */
            const appliedIds = discounts.map(d => d.promoId);
            const codeStatus = c.codes.map(code => {
                const matches = promotions.all().filter(p => p.code === code);
                const live = matches.find(p => promotions.state(p) === "ACTIVE");
                if (!live) return { code, valid: false, applied: false, hint: "This code is no longer valid. Please remove it." };
                if (appliedIds.includes(live.id)) return { code, valid: true, applied: true, promoName: live.name, hint: "" };
                const need = live.type === "ITEM"
                    ? "Add " + menuItem(live.itemId).name + " to your cart."
                    : "Add " + promotions.itemsText(live) + " to your cart.";
                return { code, valid: true, applied: false, promoName: live.name, hint: "Code accepted, but it needs: " + need };
            });

            /* reward vouchers -> free items */
            const freebies = [];
            const usableVouchers = [];
            c.voucherIds.forEach(id => {
                const r = redemptions.byId(id);
                if (r && r.userId === userId && redemptions.state(r) === "ACTIVE") {
                    usableVouchers.push(r);
                    const rw = rewards.byId(r.rewardId);
                    const rewardItem = rw && rw.menuItemId ? menuItem(rw.menuItemId) : null;
                    freebies.push({
                        voucherId: r.id,
                        code: r.code,
                        name: r.rewardName,
                        description: rewardItem ? rewardItem.description : rw ? rw.description : "",
                        image: rw && rw.image || rewardItem && rewardItem.image || rw && REWARD_IMAGES[rw.id] || "",
                        emoji: rw ? rw.emoji : "🎁",
                        category: r.rewardCategory
                    });
                }
            });

            return {
                lines, discounts, freebies, codeStatus,
                vouchers: usableVouchers,
                subtotal: fromCents(subtotalC),
                discount: fromCents(discountC),
                total: fromCents(subtotalC - discountC),
                totalCents: subtotalC - discountC
            };
        },

        /* "Almost there" hints: combos where the cart already has some items */
        suggestions(c) {
            const have = {};
            c.lines.forEach(l => { have[l.itemId] = (have[l.itemId] || 0) + l.qty; });
            const out = [];
            promotions.all().forEach(p => {
                if (p.type !== "COMBO" || promotions.state(p) !== "ACTIVE") return;
                if (p.code && !c.codes.includes(p.code)) return;
                const missing = [];
                let present = 0;
                p.components.forEach(cp => {
                    const h = have[cp.itemId] || 0;
                    if (h > 0) present++;
                    if (h < cp.qty) missing.push({ itemId: cp.itemId, qty: cp.qty - h });
                });
                const missingUnits = missing.reduce((s, m) => s + m.qty, 0);
                if (present > 0 && missingUnits > 0 && missingUnits <= 3) out.push({ promo: p, missing });
            });
            return out.slice(0, 2);
        }
    };

    /* ------------------------------------------------------------------
       10. ORDERS  (checkout ties Cart + Promotions + Rewards together)
    ------------------------------------------------------------------ */
    const orders = Object.assign(collection("orders"), {
        forUser: userId => orders.all().filter(o => o.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),

        validateCheckout(d) {
            const errors = {};
            if (!["DINE_IN", "TAKEAWAY", "DELIVERY"].includes(d.orderType)) errors.orderType = "Choose takeaway, dine-in or delivery.";
            if (d.orderType === "DINE_IN") {
                if (!String(d.table || "").trim()) errors.table = "Table number is required for dine-in.";
                else if (!V.isInt(d.table) || Number(d.table) < 1 || Number(d.table) > 30) errors.table = "Table number must be between 1 and 30.";
            }
            if (d.orderType === "DELIVERY" && !String(d.deliveryAddressId || "").trim()) {
                errors.deliveryAddressId = "Save and select a delivery address before placing this order.";
            }
            if (!String(d.phone || "").trim()) errors.phone = "Contact number is required.";
            else if (!V.isPhoneMY(d.phone)) errors.phone = "Enter a valid Malaysian mobile number, e.g. 012-3456789.";
            if (d.payment === "CARD_ONCE") {
                if (!String(d.cardName || "").trim()) errors.cardName = "Name on card is required.";
                else if (String(d.cardName).trim().length > 80) errors.cardName = "Name on card must be 80 characters or fewer.";
                const cardDigits = String(d.cardNumber || "").replace(/\D/g, "");
                if (!/^\d{13,19}$/.test(cardDigits)) errors.cardNumber = "Enter a valid card number.";
                const expiry = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(String(d.cardExpiry || "").trim());
                if (!expiry) {
                    errors.cardExpiry = "Enter the expiry date in MM/YY format.";
                } else {
                    const year = 2000 + Number(expiry[2]);
                    const month = Number(expiry[1]);
                    const now = new Date();
                    if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) {
                        errors.cardExpiry = "Card expiry date must be in the future.";
                    }
                }
                if (!/^\d{3,4}$/.test(String(d.cardCvv || "").trim())) errors.cardCvv = "Enter a 3 or 4 digit security code.";
            } else if (!["CARD", "EWALLET"].includes(d.payment) || !String(d.paymentMethodId || "").trim()) {
                errors.payment = "Select a saved card or e-wallet.";
            }
            if (String(d.notes || "").length > 150) errors.notes = "Notes must be 150 characters or fewer.";
            return errors;
        },

        async place(userId, d) {
            const user = users.byId(userId);
            if (!user || user.role !== "customer") return { ok: false, errors: { form: "Please log in with a customer account to place an order." } };
            const c = cart.get();
            if (!c.lines.length) return { ok: false, errors: { form: "Your cart is empty." } };
            const oneTimeCardDigits = d.payment === "CARD_ONCE" ? String(d.cardNumber || "").replace(/\D/g, "") : "";
            const saveCardForLater = d.payment === "CARD_ONCE" && d.saveCard === true;

            d.paymentMethodId = "";
            d.paymentMethodLabel = "";
            d.paymentAccount = "";
            if (String(d.payment || "").startsWith("METHOD:")) {
                const methodId = String(d.payment).slice(7);
                const methods = Array.isArray(user.paymentMethods) ? user.paymentMethods : [];
                const method = methods.find(m => m.id === methodId);
                if (!method) return { ok: false, errors: { payment: "The selected saved payment method is no longer available." } };
                d.paymentMethodId = method.id;
                d.paymentMethodLabel = method.label;
                d.paymentAccount = method.account;
                d.payment = method.type;
            }

            const errors = orders.validateCheckout(d);
            if (Object.keys(errors).length) return { ok: false, errors };
            if (d.payment === "CARD_ONCE") {
                const lastFour = String(d.cardNumber).replace(/\D/g, "").slice(-4);
                d.payment = "CARD";
                d.paymentMethodLabel = "Card ending in " + lastFour;
                d.paymentAccount = "**** **** **** " + lastFour;
                delete d.cardName;
                delete d.cardNumber;
                delete d.cardExpiry;
                delete d.cardCvv;
            }
            const deliveryAddress = d.orderType === "DELIVERY"
                ? (Array.isArray(user.addresses) ? user.addresses.find(a => a.id === d.deliveryAddressId) : null)
                : null;
            if (d.orderType === "DELIVERY" && !deliveryAddress) {
                return { ok: false, errors: { deliveryAddressId: "Choose a saved delivery address from your profile." } };
            }

            const priced = pricing.compute(c, userId);
            const paymentStatus = "PAID";
            let savedPaymentMethod = null;
            const requestKey = transactionKey();

            const tier = points.tierOf(userId);
            const earned = Math.floor(priced.totalCents * RULES.pointsPerRM * tier.multiplier / 100 + 1e-9);

            const order = {
                id: nextId("order", "BK-", 4),
                userId,
                customerName: user.name,
                phone: V.normPhone(d.phone),
                orderType: d.orderType,
                table: d.orderType === "DINE_IN" ? Number(d.table) : null,
                deliveryAddressId: deliveryAddress ? deliveryAddress.id : null,
                deliveryAddressLabel: deliveryAddress ? deliveryAddress.label : null,
                deliveryAddress: deliveryAddress ? deliveryAddress.address : null,
                payment: d.payment,
                paymentMethodId: d.paymentMethodId,
                paymentMethodLabel: d.paymentMethodLabel,
                paymentAccount: d.paymentAccount,
                notes: String(d.notes || "").trim(),
                lines: priced.lines.map(l => ({ itemId: l.itemId, name: l.name, qty: l.qty, unitPrice: l.unitPrice, basePrice: l.basePrice, addons: l.addons.map(x => ({ id: x.id, name: addons.byId(x.id).name, qty: x.qty, price: addons.byId(x.id).price })) })),
                discounts: priced.discounts,
                freebies: priced.freebies.map(f => ({ voucherId: f.voucherId, code: f.code, name: f.name })),
                subtotal: priced.subtotal,
                discount: priced.discount,
                total: priced.total,
                tier: tier.key,
                pointsEarned: earned,
                paymentStatus,
                status: "PLACED",
                createdAt: nowISO()
            };

            const payment = {
                id: "PAY-" + String(nextId("payment", "", 5)).padStart(5, "0"),
                invoiceId: "INV-" + order.id,
                orderId: order.id,
                userId,
                customerName: user.name,
                method: d.payment,
                paymentMethodId: d.paymentMethodId,
                paymentMethodLabel: d.paymentMethodLabel,
                paymentAccount: d.paymentAccount,
                amount: order.total,
                status: paymentStatus,
                promotionUsesCounted: false,
                createdAt: nowISO(),
                updatedAt: nowISO(),
                refundedAmount: 0
            };

            let persisted;
            try {
                persisted = await BKApi.post("api/transactions.php", {
                    action: "create",
                    transactionKey: requestKey,
                    order,
                    payment
                });
            } catch (error) {
                return { ok: false, errors: { form: error.message || "The order could not be saved to the server. No payment was recorded." } };
            }

            if (saveCardForLater) {
                const result = users.addPaymentMethod(userId, {
                    type: "CARD",
                    label: d.paymentMethodLabel,
                    cardNumber: oneTimeCardDigits
                });
                if (result.ok) {
                    savedPaymentMethod = result.method;
                    d.paymentMethodId = result.method.id;
                    order.paymentMethodId = result.method.id;
                    payment.paymentMethodId = result.method.id;
                }
            }
            order.backendTransactionId = requestKey;
            order.databaseOrderId = persisted.order.id;
            payment.backendTransactionId = requestKey;
            payment.databasePaymentId = persisted.payment.id;

            const list = orders.all();
            list.push(order);
            orders.saveAll(list);

            const payments = read("payments", []);
            payments.push(payment);
            if (payment.status === "PAID") recordPromotionUses(order, payment);
            write("payments", payments);

            /* Rewards: burn the vouchers that were applied */
            if (priced.vouchers.length) {
                const ids = priced.vouchers.map(v => v.id);
                const reds = redemptions.all();
                reds.forEach(r => {
                    if (ids.includes(r.id)) { r.status = "USED"; r.usedAt = nowISO(); r.orderId = order.id; }
                });
                redemptions.saveAll(reds);
            }

            /* Points: earn on what was actually paid */
            if (earned > 0) points.add(userId, earned, "EARN_ORDER", "Order " + order.id + " (" + tier.label + " x" + tier.multiplier + ")", order.id);

            cart.clear();
            return { ok: true, order, balance: points.balance(userId), savedPaymentMethod };
        }
    });

    function recordPromotionUses(order, payment) {
        if (!order || !payment || payment.promotionUsesCounted) return;
        const ids = Array.from(new Set((order.discounts || []).map(x => x.promoId).filter(Boolean)));
        if (ids.length) {
            const promos = promotions.all();
            promos.forEach(p => { if (ids.includes(p.id)) p.timesUsed = (p.timesUsed || 0) + 1; });
            promotions.saveAll(promos);
        }
        payment.promotionUsesCounted = true;
    }

    const payments = Object.assign(collection("payments"), {
        forUser: userId => payments.all().filter(p => p.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        byOrder: orderId => payments.all().find(p => p.orderId === orderId) || null,

        setStatus(paymentId, status, invoiceId) {
            if (!["PENDING", "PAID", "REFUNDED", "VOID"].includes(status)) {
                return { ok: false, error: "Invalid payment status." };
            }
            const list = payments.all();
            const payment = list.find(p => p.id === paymentId && (!invoiceId || p.invoiceId === invoiceId));
            if (!payment) return { ok: false, error: "Payment transaction not found." };
            if (payment.status === "VOID") return { ok: false, error: "A voided invoice cannot be updated." };
            const wasPaid = payment.status === "PAID";
            payment.status = status;
            payment.updatedAt = nowISO();
            if (status === "REFUNDED") payment.refundedAmount = payment.amount;
            if (status === "PAID" && !wasPaid && !payment.promotionUsesCounted) {
                recordPromotionUses(orders.byId(payment.orderId), payment);
            }
            write("payments", list);
            return { ok: true, payment };
        },

        voidInvoice(paymentId, invoiceId) {
            const list = payments.all();
            const payment = list.find(p => p.id === paymentId && (!invoiceId || p.invoiceId === invoiceId));
            if (!payment) return { ok: false, error: "Payment transaction not found." };
            if (payment.status === "PAID" || payment.status === "REFUNDED") {
                return { ok: false, error: "Paid or refunded invoices cannot be voided." };
            }
            payment.status = "VOID";
            payment.updatedAt = nowISO();
            write("payments", list);
            return { ok: true, payment };
        }
    });

    /* ------------------------------------------------------------------
       11. DEMO DATA
    ------------------------------------------------------------------ */
    function seedAll() {
        const t = today();

        write("users", [
            { id: "U-001", name: "Royal Admin",   email: "admin@burgerkingdom.com",  phone: "0123456789", passHash: hashPassword("Admin@123"),    role: "admin",    active: true, addresses: [], createdAt: daysAgoISO(90) },
            { id: "U-002", staffId: "BK-ST001", name: "Kingdom Staff", email: "staff@burgerkingdom.com",  phone: "0123456780", passHash: hashPassword("Staff@123"),    role: "staff",    active: true, addresses: [], createdAt: daysAgoISO(80) },
            { id: "U-003", name: "Customer", email: "customer@example.com",     phone: "0165551234", passHash: hashPassword("Customer@123"), role: "customer", active: true, addresses: [
                { id: "A-001", label: "Home", address: "12 Jalan Bukit Bintang, 55100 Kuala Lumpur", isDefault: true }
            ], paymentMethods: [
                { id: "PM-001", type: "CARD", label: "Demo Visa", account: "**** **** **** 1234", isDefault: true, createdAt: daysAgoISO(35) }
            ], createdAt: daysAgoISO(35) }
        ]);

        write("promotions", [
            { id: "PR-001", name: "New Arrival: Crown Chicken Burger", type: "ITEM", description: "Our brand new Crown Chicken Burger is here. Enjoy an introductory 20% off while it is fresh from the grill.",
              itemId: 4, discountMode: "PERCENT", discountValue: 20, isNew: true, startDate: addDays(t, -2), endDate: addDays(t, 28), status: "ACTIVE", code: "", usageLimit: 0, timesUsed: 0, createdAt: daysAgoISO(2), updatedAt: daysAgoISO(2) },
            { id: "PR-002", name: "Royal Meal Set", type: "COMBO", description: "The classic trio: a Royal Classic burger, Heritage Fries and a Royal Cola at a royal price.",
              components: [{ itemId: 1, qty: 1 }, { itemId: 3, qty: 1 }, { itemId: 6, qty: 1 }], bundlePrice: 22.90, isNew: false, startDate: addDays(t, -10), endDate: addDays(t, 60), status: "ACTIVE", code: "", usageLimit: 0, timesUsed: 0, createdAt: daysAgoISO(10), updatedAt: daysAgoISO(10) },
            { id: "PR-003", name: "Crown Feast for Two", type: "COMBO", description: "Two Golden Crown burgers, fries, onion rings and two Iced Lemon Teas. Perfect for sharing.",
              components: [{ itemId: 2, qty: 2 }, { itemId: 3, qty: 1 }, { itemId: 5, qty: 1 }, { itemId: 7, qty: 2 }], bundlePrice: 52.00, isNew: false, startDate: addDays(t, -10), endDate: addDays(t, 60), status: "ACTIVE", code: "", usageLimit: 0, timesUsed: 0, createdAt: daysAgoISO(10), updatedAt: daysAgoISO(10) },
            { id: "PR-004", name: "Milkshake Mania", type: "ITEM", description: "Chocolate Milkshake at a special price. Enter the code at checkout to unlock it.",
              itemId: 8, discountMode: "FIXED_PRICE", discountValue: 6.90, isNew: false, startDate: t, endDate: addDays(t, 14), status: "ACTIVE", code: "SHAKE69", usageLimit: 100, timesUsed: 0, createdAt: daysAgoISO(1), updatedAt: daysAgoISO(1) },
            { id: "PR-005", name: "Weekend Treat", type: "COMBO", description: "Chicken burger, onion rings and a milkshake for a relaxed weekend. Starting soon.",
              components: [{ itemId: 4, qty: 1 }, { itemId: 5, qty: 1 }, { itemId: 8, qty: 1 }], bundlePrice: 24.90, isNew: true, startDate: addDays(t, 7), endDate: addDays(t, 37), status: "ACTIVE", code: "", usageLimit: 0, timesUsed: 0, createdAt: daysAgoISO(1), updatedAt: daysAgoISO(1) },
            { id: "PR-006", name: "Grand Opening Fries", type: "ITEM", description: "Our grand opening special on Golden Heritage Fries.",
              itemId: 3, discountMode: "PERCENT", discountValue: 25, isNew: false, startDate: addDays(t, -30), endDate: addDays(t, -3), status: "ACTIVE", code: "", usageLimit: 0, timesUsed: 14, createdAt: daysAgoISO(30), updatedAt: daysAgoISO(30) }
        ]);

        write("rewards", [
            { id: "RW-001", name: "Free Golden Heritage Fries", category: "FOOD",  description: "A regular portion of our signature fries, on the house.", emoji: "🍟", pointsCost: 80,  stock: 999, minTier: "BRONZE", menuItemId: 3, status: "ACTIVE", createdAt: daysAgoISO(30) },
            { id: "RW-002", name: "Free Royal Classic Burger",  category: "FOOD",  description: "Our signature beef burger with cheese and sauce, free.", emoji: "🍔", pointsCost: 150, stock: 999, minTier: "BRONZE", menuItemId: 1, status: "ACTIVE", createdAt: daysAgoISO(30) },
            { id: "RW-003", name: "Free Iced Lemon Tea",        category: "DRINK", description: "Refreshing house-made iced lemon tea.",                  emoji: "🍋", pointsCost: 60,  stock: 999, minTier: "BRONZE", menuItemId: 7, status: "ACTIVE", createdAt: daysAgoISO(30) },
            { id: "RW-004", name: "Free Chocolate Milkshake",   category: "DRINK", description: "Thick, creamy chocolate milkshake.",                     emoji: "🍫", pointsCost: 100, stock: 999, minTier: "BRONZE", menuItemId: 8, status: "ACTIVE", createdAt: daysAgoISO(30) },
            { id: "RW-005", name: "Crown Tumbler",              category: "MERCH", description: "Insulated 500ml stainless steel tumbler with the Burger Kingdom crown.", emoji: "🥛", pointsCost: 400, stock: 20, minTier: "SILVER", menuItemId: null, status: "ACTIVE", createdAt: daysAgoISO(30) },
            { id: "RW-006", name: "Royal Crown Cap",            category: "MERCH", description: "Black cotton cap with gold embroidered crown.",          emoji: "🧢", pointsCost: 300, stock: 15, minTier: "BRONZE", menuItemId: null, status: "ACTIVE", createdAt: daysAgoISO(30) },
            { id: "RW-007", name: "Kingdom Tote Bag",           category: "MERCH", description: "Sturdy canvas tote bag for your royal shopping.",        emoji: "👜", pointsCost: 250, stock: 25, minTier: "BRONZE", menuItemId: null, status: "ACTIVE", createdAt: daysAgoISO(30) },
            { id: "RW-008", name: "Golden Crown Hoodie",        category: "MERCH", description: "Limited edition hoodie for our Gold members only.",      emoji: "🧥", pointsCost: 800, stock: 5,  minTier: "GOLD",   menuItemId: null, status: "ACTIVE", createdAt: daysAgoISO(30) }
        ]);

        write("redemptions", [
            { id: "RD-0001", code: "RWD-7K2M9Q", userId: "U-003", userName: "Customer", rewardId: "RW-003", rewardName: "Free Iced Lemon Tea", rewardCategory: "DRINK",
              pointsSpent: 60, status: "ACTIVE", redeemedAt: daysAgoISO(3), expiresOn: addDays(t, RULES.voucherValidDays - 3), usedAt: null, orderId: null }
        ]);

        write("feedback", [
            { id: "FB-0001", userId: "U-003", userName: "Customer", category: "FOOD_QUALITY", rating: 5, subject: "The Golden Crown is amazing",
              message: "The double beef patty was juicy and the caramelised onions were perfect. Best burger I have had in a long time.", orderId: "BK-1002",
              status: "ACCEPTED", staffNote: "Thank you! Shared with the kitchen team.", priority: "", actionStatus: "", reviewedBy: "Kingdom Staff",
              reviewedAt: daysAgoISO(15), pointsAwarded: 20, createdAt: daysAgoISO(16), updatedAt: daysAgoISO(15) },
            { id: "FB-0002", userId: "U-003", userName: "Customer", category: "SUGGESTION", rating: 4, subject: "Please add a spicy chicken burger",
              message: "I would love to see a spicy chicken burger on the menu, maybe with a jalapeno sauce. Many of my friends would order it too.", orderId: null,
              status: "HIGHLIGHTED", staffNote: "Great idea, the kitchen is testing a spicy recipe.", priority: "MEDIUM", actionStatus: "IN_PROGRESS", reviewedBy: "Royal Admin",
              reviewedAt: daysAgoISO(5), pointsAwarded: 50, createdAt: daysAgoISO(8), updatedAt: daysAgoISO(5) },
            { id: "FB-0003", userId: "U-003", userName: "Customer", category: "SERVICE", rating: 2, subject: "Slow service during lunch",
              message: "I waited almost 25 minutes for my order at lunch time even though the restaurant was not very full. Please add more staff at peak hours.", orderId: "BK-1003",
              status: "PENDING", staffNote: "", priority: "", actionStatus: "", reviewedBy: "", reviewedAt: null, pointsAwarded: 0, createdAt: daysAgoISO(1), updatedAt: daysAgoISO(1) }
        ]);

        const line = (id, qty) => { const m = menuItem(id); return { itemId: id, name: m.name, qty, unitPrice: m.price }; };
        const mk = (id, ago, lines, total) => ({
            id, userId: "U-003", customerName: "Customer", phone: "0165551234", orderType: "TAKEAWAY", table: null, payment: "CASH", notes: "",
            lines, discounts: [], freebies: [], subtotal: total, discount: 0, total, tier: "BRONZE", pointsEarned: total, status: "COMPLETED", createdAt: daysAgoISO(ago)
        });
        write("orders", [
            mk("BK-1001", 30, [line(1, 2), line(3, 1), line(6, 2)], 48),
            mk("BK-1002", 18, [line(2, 2), line(3, 2), line(5, 1), line(8, 1), line(6, 3)], 85),
            mk("BK-1003", 7,  [line(1, 4), line(2, 1), line(3, 2), line(8, 1), line(5, 1)], 111)
        ]);

        write("payments", [
            { id: "PAY-00001", invoiceId: "INV-BK-1001", orderId: "BK-1001", userId: "U-003", customerName: "Customer", method: "CASH", amount: 48, status: "PAID", createdAt: daysAgoISO(30), updatedAt: daysAgoISO(30), refundedAmount: 0 },
            { id: "PAY-00002", invoiceId: "INV-BK-1002", orderId: "BK-1002", userId: "U-003", customerName: "Customer", method: "CARD", amount: 85, status: "PAID", createdAt: daysAgoISO(18), updatedAt: daysAgoISO(18), refundedAmount: 0 },
            { id: "PAY-00003", invoiceId: "INV-BK-1003", orderId: "BK-1003", userId: "U-003", customerName: "Customer", method: "EWALLET", amount: 111, status: "REFUNDED", createdAt: daysAgoISO(7), updatedAt: daysAgoISO(2), refundedAmount: 111 }
        ]);

        const L = [
            [50,  "WELCOME",      "Welcome bonus for joining the Kingdom", "U-003", 35],
            [48,  "EARN_ORDER",   "Order BK-1001 (Bronze x1)",             "BK-1001", 30],
            [85,  "EARN_ORDER",   "Order BK-1002 (Bronze x1)",             "BK-1002", 18],
            [20,  "EARN_FEEDBACK","Feedback FB-0001 accepted",             "FB-0001", 15],
            [111, "EARN_ORDER",   "Order BK-1003 (Bronze x1)",             "BK-1003", 7],
            [50,  "EARN_FEEDBACK","Feedback FB-0002 highlighted",          "FB-0002", 5],
            [-60, "REDEEM",       "Redeemed: Free Iced Lemon Tea",         "RD-0001", 3]
        ];
        write("ledger", L.map((x, i) => ({ id: "L-" + String(i + 1).padStart(5, "0"), userId: "U-003", delta: x[0], type: x[1], note: x[2], ref: x[3], date: daysAgoISO(x[4]) })));

        write("counters", { user: 3, promo: 6, feedback: 3, reward: 8, redemption: 1, order: 1003, ledger: L.length });
        write("cart", { lines: [], codes: [], voucherIds: [] });
        write("session", null);
        write("loginFails", {});
        write("seed", SEED_VERSION);
    }

    function resetDemoData() {
        try {
            Object.keys(localStorage).filter(k => k.indexOf("bk_") === 0 && k !== "bk_burgerTheme").forEach(k => localStorage.removeItem(k));
        } catch (e) { /* ignore */ }
        seedAll();
    }

    if (read("seed", null) !== SEED_VERSION) seedAll();

    if (read("demoCustomerNameVersion", null) !== "1") {
        const users = read("users", []);
        const demoCustomer = users.find(user =>
            user.id === "U-003" && user.email === "customer@example.com" && user.name === "Demo Customer");
        if (demoCustomer) {
            demoCustomer.name = "Customer";
            write("users", users);
        }
        [
            ["redemptions", "userName"],
            ["feedback", "userName"],
            ["orders", "customerName"],
            ["payments", "customerName"]
        ].forEach(([key, field]) => {
            const records = read(key, []);
            let changed = false;
            records.forEach(record => {
                if (record.userId === "U-003" && record[field] === "Demo Customer") {
                    record[field] = "Customer";
                    changed = true;
                }
            });
            if (changed) write(key, records);
        });
        write("demoCustomerNameVersion", "1");
    }

    /* Keep the original 100-item catalogue as the baseline for local admin edits. */
    const ORIGINAL_MENU = MENU.slice();

    /* ------------------------------------------------------------------ */
    return {
        RULES, TIERS, MENU, ADDONS, FEEDBACK_CATEGORIES,
        setMenu: function (items) {
            if (!Array.isArray(items)) return false;
            MENU.splice(0, MENU.length, ...items);
            return true;
        },
        menuAdmin: {
            load: function () {
                const overrides = read("menu_overrides", {});
                const deleted = read("menu_deleted", []);
                const added = read("menu_added", []);
                const merged = ORIGINAL_MENU.filter(function (item) { return !deleted.includes(Number(item.id)); })
                    .map(function (item) { return overrides[String(item.id)] ? Object.assign({}, item, overrides[String(item.id)]) : item; });
                added.forEach(function (item) { if (!deleted.includes(Number(item.id))) merged.push(item); });
                MENU.splice(0, MENU.length, ...merged);
                return MENU;
            },
            save: function (item) {
                const id = Number(item.id);
                const base = ORIGINAL_MENU.find(function (x) { return Number(x.id) === id; });
                if (base && id <= 100) {
                    const overrides = read("menu_overrides", {}); overrides[String(id)] = item; write("menu_overrides", overrides);
                } else {
                    const added = read("menu_added", []); const index = added.findIndex(function (x) { return Number(x.id) === id; });
                    if (index >= 0) added[index] = item; else added.push(item); write("menu_added", added);
                }
                return true;
            },
            add: function (item) {
                const added = read("menu_added", []);
                const ids = ORIGINAL_MENU.map(function (x) { return Number(x.id) || 0; }).concat(added.map(function (x) { return Number(x.id) || 0; }));
                const lastId = Math.max(100, Number(read("menu_last_id", 100)) || 100, ...ids);
                item.id = lastId + 1; write("menu_last_id", item.id); added.push(item); write("menu_added", added); return item;
            },
            remove: function (id) {
                const numericId = Number(id), deleted = read("menu_deleted", []);
                if (!deleted.includes(numericId)) deleted.push(numericId); write("menu_deleted", deleted);
                const added = read("menu_added", []).filter(function (x) { return Number(x.id) !== numericId; }); write("menu_added", added);
                const overrides = read("menu_overrides", {}); delete overrides[String(numericId)]; write("menu_overrides", overrides);
                return true;
            }
        },
        read, write, nextId, collection, resetDemoData,
        toCents, fromCents, money, today, addDays, daysBetween, nowISO, formatDate, formatDateTime, V,
        menuItem, addons, users, points, promotions, rewards, redemptions, feedback, cart, pricing, orders, payments
    };
})();
