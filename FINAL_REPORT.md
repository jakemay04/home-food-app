# Home Food App Final Report

## Project Summary

The Home Food App is designed to help automate home food management with your phone, curate shopping items, present good deals and prices, and let you create pickup or shopping orders at your favorite grocery stores. It uses the phone camera for barcode scanning, Supabase and edge functions to store and calculate budgets, food levels, and prices, and grocery store APIs for cart creation and deals.

## Diagram

```mermaid
erDiagram
    AUTH_USERS ||--o{ PANTRY_ITEMS : owns
    AUTH_USERS ||--o{ RESTOCK_CARTS : owns
    AUTH_USERS ||--o| GROCERY_BUDGETS : has
    AUTH_USERS ||--o{ RESTOCK_SHARES : creates
    AUTH_USERS ||--o| KROGER_ACCOUNTS : connects
    AUTH_USERS ||--o{ KROGER_OAUTH_STATES : authorizes

    RESTOCK_CARTS ||--o{ RESTOCK_CART_ITEMS : contains
    PANTRY_ITEMS o|--o{ RESTOCK_CART_ITEMS : may_source

    AUTH_USERS {
        uuid id PK
    }

    PANTRY_ITEMS {
        uuid id PK
        uuid user_id FK
        text name
        numeric quantity
        text unit
        date expires_on
        text location
        text barcode
        numeric low_stock_at
        timestamptz created_at
    }

    RESTOCK_CARTS {
        uuid id PK
        uuid user_id FK
        text name
        timestamptz bought_at
        timestamptz ordered_at
        timestamptz inventory_applied_at
        numeric counted_total
        numeric sample_total
        integer unpriced_count
        timestamptz created_at
    }

    RESTOCK_CART_ITEMS {
        uuid id PK
        uuid cart_id FK
        uuid pantry_item_id FK
        text name
        numeric quantity
        text unit
        text barcode
        numeric unit_price
        numeric regular_price
        text price_mode
        text deal_label
        text product_url
        timestamptz created_at
    }

    GROCERY_BUDGETS {
        uuid user_id PK
        numeric monthly_amount
        timestamptz updated_at
    }

    RESTOCK_SHARES {
        text token PK
        uuid user_id FK
        jsonb payload
        timestamptz created_at
    }

    PRICE_CACHE {
        text cache_key PK
        jsonb payload
        timestamptz fetched_at
    }

    KROGER_ACCOUNTS {
        uuid user_id PK
        text access_token
        text refresh_token
        timestamptz expires_at
        text scope
        timestamptz updated_at
    }

    KROGER_OAUTH_STATES {
        text state_hash PK
        uuid user_id FK
        text redirect_uri
        timestamptz expires_at
        timestamptz created_at
    }
```

## Demo Video

[Watch the demo video](https://youtube.com/shorts/fiTutPH03H8?feature=share)

## What Did You Learn?

I learned a lot about creating a larger system to support multiple features and about system design for future features like a Redis queue or embedding grocery items for suggestions. I also learned a lot about AI development and how to use multi-agent workflows.

## Does Your Project Integrate with AI?

Not currently. In the future, I plan to use AI for item suggestions and curated cart building.

## How Did You Use AI to Build Your Project?

I used a mix of Grokbot and Codex for development. Grokbot helped orchestrate different agents and make design decisions. Codex helped with debugging and resolving issues.

## Why Is This Project Interesting to You?

I first became interested in using my phone as a barcode scanner in CS 111. Then my wife complained about constantly checking the cabinet to see what groceries we already had. I wanted to help her and was also interested in automating purchases through the Walmart and Kroger APIs, since their app designs are frankly terrible.

## Post in Channel Link
[Jake May's Teams post](https://teams.cloud.microsoft/l/message/19:b7a9fa30a7b445a086318d36000bc4af@thread.tacv2/1796951990573?tenantId=c6fc6e9b-51fb-48a8-b779-9ee564b40413&groupId=a934451f-d246-405c-b387-774fdd5b47c2&parentMessageId=1796951990573&teamName=CS%20452%20(Fall%202026)%20001&channelName=Report%20-%20Final%20Project&createdTime=1796951990573)

**Yes, this project can be shared.**
