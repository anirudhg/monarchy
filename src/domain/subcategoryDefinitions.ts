/**
 * One-line definitions of the built-in sub-categories, sent with each AI request so AI
 * files by these meanings. The same for every household; the user's own past filings,
 * sent as examples, override them (decision 0012). Approved in the "sub-category
 * definitions" doc (Dec 2026). Sub-categories the user makes go to AI by name only.
 *
 * Keyed by sub-category key (see defaultCategories.ts). Examples are well-known
 * merchants, never real transactions.
 */
export interface SubcategoryDefinition {
  /** What belongs here, with example merchants. */
  covers: string;
  /** Look-alikes that belong elsewhere, or null. */
  notHere: string | null;
}

const d = (covers: string, notHere: string | null = null): SubcategoryDefinition => ({
  covers,
  notHere,
});

export const SUBCATEGORY_DEFINITIONS: Readonly<Record<string, SubcategoryDefinition>> = {
  // Income
  paychecks: d(
    'Salary and wages from an employer (ADP, Gusto, Workday payroll deposits)',
    'RSU sales → Equity',
  ),
  interest: d('Interest paid on bank and savings accounts', 'Card cashback → Other Income'),
  'business-income': d(
    'Payments for your own business or side work (Stripe, Square payouts, client payments)',
    'Paychecks',
  ),
  'other-income': d(
    'Income that fits nowhere else: cashback, tax refunds, money gifts received',
    'Moves from your own accounts → Account Transfer',
  ),
  'rsu-income': d(
    'Proceeds from selling vested company shares (Schwab, E*Trade, Fidelity deposits)',
    'Paychecks',
  ),
  'rental-income': d('Rent received from tenants', 'Rent you pay → Mortgage & Rent'),

  // Housing
  'mortgage-rent': d(
    'Mortgage payments and rent you pay (Rocket Mortgage, a landlord, Bilt Rent)',
    'HOA → HOA Fees; property tax → Taxes; home insurance → Insurance',
  ),
  'home-improvement': d(
    'Repairs, renovation and upgrades (Home Depot, Lowe’s, Ace Hardware, contractors, Thumbtack)',
    'Cleaners, gardeners, pest control → Home Maintenance; furniture and decor → Home',
  ),
  'hoa-fees': d('Homeowners or condo association dues'),
  'home-maintenance': d(
    'Regular upkeep services: house cleaners, gardeners and lawn care, pest control, pool and gutter cleaning (Handy, Molly Maid, TruGreen, Terminix)',
    'Repairs and renovation → Home Improvement',
  ),

  // Bills & Utilities
  garbage: d('Trash and recycling service (Waste Management, Republic Services, Recology)'),
  water: d('Water and sewer bills'),
  'gas-electric': d(
    'Electricity and natural gas (PG&E, Con Edison, Duke Energy)',
    'Car fuel → Gas',
  ),
  'internet-cable': d(
    'Home internet and cable TV (Xfinity, Spectrum, AT&T Internet)',
    'Streaming → Entertainment & Recreation',
  ),
  phone: d(
    'Mobile and landline plans (Verizon, T-Mobile, AT&T Wireless, Mint Mobile)',
    'Buying a phone → Electronics',
  ),

  // Food & Dining
  groceries: d(
    'Supermarkets and food shopping, formula and baby food (Safeway, Trader Joe’s, Whole Foods, Costco, Instacart)',
    'General shopping at Target or Walmart → Shopping',
  ),
  'restaurants-bars': d(
    'Restaurants, takeout, delivery, bars (DoorDash, Uber Eats, Chipotle)',
    'Coffee shops → Coffee Shops',
  ),
  'coffee-shops': d('Coffee and tea shops (Starbucks, Blue Bottle, Peet’s, Philz)'),

  // Auto & Transport
  'auto-payment': d(
    'Car loan or lease payments (Toyota Financial, Honda Financial, Tesla)',
    'Car insurance → Insurance',
  ),
  gas: d(
    'Fuel and EV charging (Shell, Chevron, Costco Gas, ChargePoint, Tesla Supercharger)',
    'Home gas → Gas & Electric',
  ),
  'auto-maintenance': d(
    'Service, repairs, tires, car washes, registration (Jiffy Lube, Firestone, DMV)',
  ),
  'parking-tolls': d('Parking and tolls (FasTrak, E-ZPass, SpotHero, ParkMobile)'),
  'public-transit': d(
    'Trains, buses, ferries (Clipper, BART, Caltrain, MTA)',
    'Flights → Travel & Vacation',
  ),
  'taxi-ride-shares': d('Uber, Lyft, Waymo, taxis', 'Uber Eats → Restaurants & Bars'),
  'car-rental': d('Rental cars and car sharing (Hertz, Enterprise, Turo, Zipcar)'),

  // Children
  'child-care': d(
    'Daycare, preschool, nannies, babysitters (Bright Horizons, KinderCare, Care.com)',
    'School tuition → Education',
  ),
  'child-activities': d(
    'Kids’ classes, camps, sports and lessons (swim lessons, summer camp, The Little Gym)',
    'Toys and baby supplies → Shopping',
  ),

  // Health & Wellness
  medical: d(
    'Doctors, dentists, hospitals, labs, pharmacies, therapy, glasses, for anyone in the family (CVS Pharmacy, Walgreens, Kaiser, One Medical)',
    'Health insurance premiums → Insurance',
  ),
  fitness: d(
    'Gyms and fitness classes (Equinox, ClassPass, Peloton membership)',
    'Kids’ sports → Child Activities',
  ),
  'pregnancy-birth': d(
    'Prenatal care, birth costs, doulas, breast pumps',
    'Baby gear → Home; diapers → Shopping',
  ),

  // Shopping
  shopping: d(
    'General and online stores, diapers, toys, baby supplies (Amazon, Target, Walmart)',
    'Clothes, electronics and home goods when clear',
  ),
  clothing: d(
    'Clothes, shoes and accessories for everyone, kids included (Nike, Old Navy, Zara, Carter’s)',
  ),
  home: d(
    'Furniture, decor, kitchenware, bedding, baby gear and nursery (IKEA, Wayfair, Crate & Barrel)',
    'Repairs and tools → Home Improvement',
  ),
  electronics: d(
    'Computers, phones and gadgets (Apple Store, Best Buy, B&H)',
    'App subscriptions → Entertainment & Recreation',
  ),

  // Travel & Lifestyle
  'travel-vacation': d(
    'Flights, hotels, vacation rentals (United, Delta, Marriott, Airbnb, Expedia)',
    'Rental cars → Car Rental',
  ),
  'entertainment-recreation': d(
    'Streaming, apps, movies, concerts, events, games, hobbies (Netflix, Spotify, AMC, Ticketmaster)',
  ),
  personal: d('Haircuts, beauty, spa, dry cleaning (Great Clips, Sephora)'),
  pets: d('Pet food, vets, grooming, boarding (Chewy, Petco, Rover)'),

  // Education
  education: d(
    'Tuition, school fees, books and courses for anyone (universities, Coursera)',
    'Daycare → Child Care; 529 deposits → College Savings (529)',
  ),

  // Gifts & Donations
  gifts: d('Presents and gift cards for others', 'Purchases that may be gifts → what was bought'),
  charity: d('Donations and religious giving (GoFundMe, Red Cross, a church)'),

  // Financial
  'loan-repayment': d(
    'Personal and student loan payments (SoFi, Navient, Nelnet)',
    'Mortgage → Mortgage & Rent; car → Auto Payment; card payments → Account Transfer',
  ),
  'financial-legal-services': d(
    'Accountants, tax prep, lawyers, financial advisors (TurboTax, H&R Block, LegalZoom)',
  ),
  'financial-fees': d(
    'Bank and card fees: annual, late, foreign transaction, ATM fees, interest charged',
    'Interest earned → Interest',
  ),
  'cash-atm': d('Cash withdrawals', 'ATM fees → Financial Fees'),
  insurance: d(
    'Home, renters, auto, life, health and umbrella premiums (GEICO, State Farm, Lemonade)',
    'Copays → Medical',
  ),
  taxes: d(
    'Income, estimated and property tax payments (IRS, state tax board, county)',
    'Tax prep → Financial & Legal Services; refunds → Other Income',
  ),

  // Other
  miscellaneous: d('Last resort when nothing else fits; prefer answering "unsure"'),
  'business-expenses': d('Costs of your own business or side work (supplies, software, ads)'),

  // Transfers
  transfer: d(
    'Moves between your own accounts: card payments, checking to savings ("Payment to Chase Card", "Online Transfer to SAV")',
    'Venmo or Zelle to other people: answer "unsure"; investing → Savings',
  ),

  // Savings
  'college-savings-529': d('Contributions to 529 plans (ScholarShare, my529)'),
  retirement: d(
    'IRA and other retirement contributions from your bank (Vanguard, Fidelity)',
    '401(k) from paychecks never reaches the bank',
  ),
  'health-savings': d(
    'Deposits into a health savings account (HSA) from your bank (HealthEquity, Fidelity HSA)',
    'Doctor and pharmacy bills paid from it → Medical',
  ),
  brokerage: d(
    'Deposits into taxable investment accounts (Schwab, Fidelity, Robinhood)',
    'RSU sale proceeds → Equity',
  ),
  'cash-equivalents': d(
    'Money set aside in high-yield savings, money market funds, CDs or Treasury bills (Marcus, Ally, Wealthfront Cash, TreasuryDirect)',
    'Interest earned → Interest',
  ),
};
