# Bronnen van afbeeldingen en gegevens

Alles hieronder mag in de app worden gebruikt onder de genoemde licentie. De app noemt de bron bij elke foto en tekening; dit bestand is het volledige overzicht.

## Voedingswaarden

- **USDA FoodData Central, SR Legacy (april 2018)**, publiek domein. https://fdc.nal.usda.gov — de energie en macro's van de gedeelde recepten zijn hieruit berekend (`supabase/seed/usda-sr-legacy.json`, `scripts/recipe-seed.mjs`).
- **Open Food Facts**, ODbL, voor gescande producten (Edge Function `lookup-product`).
- **NEVO-online versie 2025/9.0, RIVM, Bilthoven** (https://nevo-online.rivm.nl), voor onverpakte producten. Alleen ongewijzigd en met deze bronvermelding, en gebruikers betalen er nooit voor (voorwaarden van de download, akkoord 2026-11-28). De tabel staat niet in git (`docs/nevo.md`, `scripts/nevo-import.mjs`). In de app: "Over Fitling".

## Aanbiedingen

- **PrijsProfeet** (https://www.prijsprofeet.nl), API-voorwaarden versie 1.15 van 4 november 2026 (https://www.prijsprofeet.nl/api-voorwaarden). Gebruik is toegestaan, ook commercieel op het gratis plan, met een zichtbare bronvermelding en een link naar prijsprofeet.nl op elk scherm met hun data (in de app: onder de aanbiedingen op de boodschappenlijst, en in "Over Fitling"). Productnamen en -afbeeldingen zijn van de supermarkten; de verzameling valt onder het databankrecht van PrijsProfeet. De data wordt niet doorgegeven, en wordt binnen 14 dagen gewist als het gebruik stopt.

## Tekeningen van oefeningen

- **Everkinetic** (https://github.com/everkinetic/data), CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Bewerkt: witte achtergrond verwijderd en de lijnen in de inktkleur van de app. De bewerkte tekeningen in `Fitling/Resources/Assets.xcassets/Exercises` vallen onder dezelfde licentie.
  - Van de twee laatst toegevoegde oefeningen de precieze bestanden:
    - Kabel crossover: [0048-relaxation.png](https://github.com/everkinetic/data/blob/446bb9a3d0c3beb6b84f7c9d77dfc8af707a2ab6/dist/png/0048-relaxation.png) als begin en [0048-tension.png](https://github.com/everkinetic/data/blob/446bb9a3d0c3beb6b84f7c9d77dfc8af707a2ab6/dist/png/0048-tension.png) als eind.
    - Schouderdrukken met dumbbells (niet in `dist/png`, wel in `src/images-web`): [dumbbell-shoulder-press-1.png](https://github.com/everkinetic/data/blob/446bb9a3d0c3beb6b84f7c9d77dfc8af707a2ab6/src/images-web/dumbbell-shoulder-press-1.png) als begin en [dumbbell-shoulder-press-2.png](https://github.com/everkinetic/data/blob/446bb9a3d0c3beb6b84f7c9d77dfc8af707a2ab6/src/images-web/dumbbell-shoulder-press-2.png) als eind.

## Animaties van oefeningen

- **Eigen werk**, zonder bestanden van anderen: figuur, toestellen en bewegingen komen uit de code in `design/oefeningen/3d`. Opnieuw maken, vanuit die map:
  1. `blender -b --factory-startup -P render.py -- <map>` tekent de beelden (Blender 5.3).
  2. `python build.py <map>` maakt `Fitling/Resources/ExerciseAnimations` (Pillow nodig).
  3. `python -m unittest` toetst van alle 113 oefeningen de houdingen en de techniek, en de bestanden in de app.
- De namen van de tachtig in november 2026 toegevoegde oefeningen zijn gekozen naast de lijst van [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense). Alleen gangbare namen zijn bekeken: uitleg, spieren, houdingen en beelden zijn zelf geschreven en gemaakt.

## Foto's van recepten (Wikimedia Commons)

| Recept | Foto | Maker | Licentie |
|---|---|---|---|
| Shakshuka | [Shakshuka (28310896066).jpg](https://commons.wikimedia.org/wiki/File:Shakshuka_(28310896066).jpg) | Luca Nebuloni from Milan, Italy | CC BY 2.0 |
| Omelet met spinazie en feta | [Egg and spinach breakfast omelet.jpg](https://commons.wikimedia.org/wiki/File:Egg_and_spinach_breakfast_omelet.jpg) | Kurt Kaiser | CC0 |
| Avocadotoast met ei | [Avocado and Egg Toast (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Avocado_and_Egg_Toast_(Unsplash).jpg) | Joseph Gonzalez miracletwentyone | CC0 |
| Havermout met appel en kaneel | [Apple cinnamon oatmeal.jpg](https://commons.wikimedia.org/wiki/File:Apple_cinnamon_oatmeal.jpg) | Shisma | CC BY 4.0 |
| Yoghurt met granola en fruit | [Parfaits at Harvest Table - February 2023 - Sarah Stierch.jpg](https://commons.wikimedia.org/wiki/File:Parfaits_at_Harvest_Table_-_February_2023_-_Sarah_Stierch.jpg) | Missvain | CC BY 4.0 |
| Linzensoep | [Homemade Lentil Soup - Lavash 2025-02-10.jpg](https://commons.wikimedia.org/wiki/File:Homemade_Lentil_Soup_-_Lavash_2025-02-10.jpg) | Andy Li | CC0 |
| Caesarsalade met kip | [Caesar salad with chicken - Cambridge, MA.jpg](https://commons.wikimedia.org/wiki/File:Caesar_salad_with_chicken_-_Cambridge,_MA.jpg) | Daderot | CC0 |
| Wrap met kip en groente | [Chicken wrap 2.jpg](https://commons.wikimedia.org/wiki/File:Chicken_wrap_2.jpg) | HutheMeow | CC BY-SA 4.0 |
| Tomatensoep met brood | [Cream of Tomato Soup.JPG](https://commons.wikimedia.org/wiki/File:Cream_of_Tomato_Soup.JPG) | Miansari66 | CC0 |
| Quinoasalade met feta | [Quinoa Salad (5045982815).jpg](https://commons.wikimedia.org/wiki/File:Quinoa_Salad_(5045982815).jpg) | Geoff Peters from Vancouver, BC, Canada | CC BY 2.0 |
| Roggebrood met tonijnsalade | [Mmm... tuna salad on rye.jpg](https://commons.wikimedia.org/wiki/File:Mmm..._tuna_salad_on_rye.jpg) | jeffreyw | CC BY 2.0 |
| Hummus met groentesticks | [Hummus (6815671096).jpg](https://commons.wikimedia.org/wiki/File:Hummus_(6815671096).jpg) | Lablascovegmenu from London | CC BY 2.0 |
| Spaghetti bolognese | [Spaghetti Bolognese - Figaros, Brighton 2023-10-06.jpg](https://commons.wikimedia.org/wiki/File:Spaghetti_Bolognese_-_Figaros,_Brighton_2023-10-06.jpg) | Andy Li | CC0 |
| Kipcurry met rijst | [Chicken curry rice - Milk No Sugar.jpg](https://commons.wikimedia.org/wiki/File:Chicken_curry_rice_-_Milk_No_Sugar.jpg) | Andy Li | CC0 |
| Chili con carne | [Chili con carne (5034005470).jpg](https://commons.wikimedia.org/wiki/File:Chili_con_carne_(5034005470).jpg) | cyclonebill from Copenhagen, Denmark | CC BY-SA 2.0 |
| Zalm met broccoli en aardappeltjes | [Mittagessen Broccoli Lachs Kartoffeln.JPG](https://commons.wikimedia.org/wiki/File:Mittagessen_Broccoli_Lachs_Kartoffeln.JPG) | Chin tin tin | CC BY-SA 3.0 |
| Roerbak met tofu | [Crispy Tofu - Stir Fry by CK 2025-04-06.jpg](https://commons.wikimedia.org/wiki/File:Crispy_Tofu_-_Stir_Fry_by_CK_2025-04-06.jpg) | Andy Li | CC0 |
| Risotto met champignons en erwten | [Risotto ai funghi porcini.JPG](https://commons.wikimedia.org/wiki/File:Risotto_ai_funghi_porcini.JPG) | Number55 | CC BY-SA 3.0 |
| Boerenkoolstamppot met rookworst | [Boerenkool stamppot.jpg](https://commons.wikimedia.org/wiki/File:Boerenkool_stamppot.jpg) | M.Minderhoud | CC BY-SA 3.0 |
| Lasagne met spinazie | [Lasagne al forno.jpg](https://commons.wikimedia.org/wiki/File:Lasagne_al_forno.jpg) | Ricettario di Mamidoli | CC BY-SA 4.0 |
| Gebakken rijst met ei | [Chinese egg fried rice.jpg](https://commons.wikimedia.org/wiki/File:Chinese_egg_fried_rice.jpg) | Euniceyeoh07 | CC BY-SA 4.0 |
| Kikkererwtencurry met rijst | [Chana Masala - Mohammed - Spice Of Life 2024-05-27.jpg](https://commons.wikimedia.org/wiki/File:Chana_Masala_-_Mohammed_-_Spice_Of_Life_2024-05-27.jpg) | Andy Li | CC0 |
| Groene smoothie | [Green Smoothie.jpg](https://commons.wikimedia.org/wiki/File:Green_Smoothie.jpg) | Annapowell | CC BY-SA 4.0 |
| Bananenpannenkoekjes met blauwe bessen | [American Pancakes with banana and blueberries - Jonny's Goring Bar & Kitchen 2026-01-29.jpg](https://commons.wikimedia.org/wiki/File:American_Pancakes_with_banana_and_blueberries_-_Jonny%27s_Goring_Bar_%26_Kitchen_2026-01-29.jpg) | Andy Li | CC0 |
| Overnight oats met sojadrink en blauwe bessen | [Protein overnight oats.jpg](https://commons.wikimedia.org/wiki/File:Protein_overnight_oats.jpg) | Nervy8924 | CC BY-SA 4.0 |
| Chiapudding met aardbeien en blauwe bessen | [Chia seed pudding in a tea cup.jpg](https://commons.wikimedia.org/wiki/File:Chia_seed_pudding_in_a_tea_cup.jpg) | Miscellaneous contributor | CC0 |
| Wentelteefjes met fruit en yoghurt | [Healthier French Toast - 50301771713.jpg](https://commons.wikimedia.org/wiki/File:Healthier_French_Toast_-_50301771713.jpg) | Alabama Extension | CC0 |
| Birchermuesli met appel en banaan | [Muesli.jpg](https://commons.wikimedia.org/wiki/File:Muesli.jpg) | VirtualSteve | CC BY-SA 2.5 |
| Roerei op volkorenbrood met tomaat | [Scrambled eggs on toast - Joe's Cafe 2024-04-14.jpg](https://commons.wikimedia.org/wiki/File:Scrambled_eggs_on_toast_-_Joe%27s_Cafe_2024-04-14.jpg) | Andy Li | CC0 |
| Volkorenbrood met pindakaas en banaan | [Peanut butter and banana on toasted homemade bread - Massachusetts.jpg](https://commons.wikimedia.org/wiki/File:Peanut_butter_and_banana_on_toasted_homemade_bread_-_Massachusetts.jpg) | Daderot | CC0 |
| Havermout met banaan en walnoten | [Porrrrrrage.jpg](https://commons.wikimedia.org/wiki/File:Porrrrrrage.jpg) | Comotoze | CC BY-SA 4.0 |
| Omelet met champignons | [Omelette aux girolles 0001.jpg](https://commons.wikimedia.org/wiki/File:Omelette_aux_girolles_0001.jpg) | Arnaud 25 | CC BY-SA 3.0 |
| Smoothiebowl met fruit en yoghurt | [Smoothie bowl.jpg](https://commons.wikimedia.org/wiki/File:Smoothie_bowl.jpg) | Marife.altabano | CC BY-SA 4.0 |
| Roerei van tofu met spinazie | [Tofu Scramble in New Orleans.jpg](https://commons.wikimedia.org/wiki/File:Tofu_Scramble_in_New_Orleans.jpg) | Bart Everson | CC BY 2.0 |
| Uitsmijter met ham en kaas | [Uitsmijter ham kaas.jpg](https://commons.wikimedia.org/wiki/File:Uitsmijter_ham_kaas.jpg) | Weetjesman | CC BY-SA 4.0 |
| Erwtensoep met rookworst | [Pea soup 2.jpg](https://commons.wikimedia.org/wiki/File:Pea_soup_2.jpg) | Tiia Monto | CC BY-SA 3.0 |
| Kippensoep met vermicelli | [Chicken Noodle Soup US.jpg](https://commons.wikimedia.org/wiki/File:Chicken_Noodle_Soup_US.jpg) | Nichijyou123 | CC BY-SA 4.0 |
| Pompoensoep met rode linzen | [-2021-11-01 Bowl of homemade pumpkin soup, Trimingham, Norfolk.JPG](https://commons.wikimedia.org/wiki/File:-2021-11-01_Bowl_of_homemade_pumpkin_soup,_Trimingham,_Norfolk.JPG) | Kolforn | CC BY-SA 4.0 |
| Salade niçoise met tonijn | [French Salade nicoise (4520629896).jpg](https://commons.wikimedia.org/wiki/File:French_Salade_nicoise_(4520629896).jpg) | Katrin Gilger | CC BY-SA 2.0 |
| Griekse salade met feta en pita | [Flickr - cyclonebill - Græsk salat.jpg](https://commons.wikimedia.org/wiki/File:Flickr_-_cyclonebill_-_Gr%C3%A6sk_salat.jpg) | cyclonebill | CC BY-SA 2.0 |
| Pastasalade met tonijn en ei | [Tuna pasta salad.jpg](https://commons.wikimedia.org/wiki/File:Tuna_pasta_salad.jpg) | FotoosVanRobin from Netherlands | CC BY-SA 2.0 |
| Pita met falafel en tahinsaus | [Pita felafel.jpg](https://commons.wikimedia.org/wiki/File:Pita_felafel.jpg) | Gilabrand at English Wikipedia | CC BY 3.0 |
| Broodje gezond | [20220822 Broodje gezond (cropped).jpg](https://commons.wikimedia.org/wiki/File:20220822_Broodje_gezond_(cropped).jpg) | Ziko van Dijk | CC BY-SA 4.0 |
| Couscoussalade met linzen | [Couscous and lentil salad (3658113458).jpg](https://commons.wikimedia.org/wiki/File:Couscous_and_lentil_salad_(3658113458).jpg) | Karen and Brad Emerson | CC BY 2.0 |
| Hutspot met karbonade | [2015 0330 Hutspot karbonade.jpg](https://commons.wikimedia.org/wiki/File:2015_0330_Hutspot_karbonade.jpg) | Takeaway | CC BY-SA 4.0 |
| Andijviestamppot met spekjes en kaas | [2015 1021 Andijviestamppot met speklap.jpg](https://commons.wikimedia.org/wiki/File:2015_1021_Andijviestamppot_met_speklap.jpg) | Takeaway | CC BY-SA 4.0 |
| Nasi goreng met kip en ei | [Nasi goreng indonesia.jpg](https://commons.wikimedia.org/wiki/File:Nasi_goreng_indonesia.jpg) | Helito | CC BY-SA 4.0 |
| Kipfilet met sperziebonen en aardappelen | [Chicken potatos green beans dinner on plate.jpg](https://commons.wikimedia.org/wiki/File:Chicken_potatos_green_beans_dinner_on_plate.jpg) | Infrogmation of New Orleans | CC BY 2.0 |
| Macaroni met gehakt en groente | [Печени болоњезе макарони.jpg](https://commons.wikimedia.org/wiki/File:%D0%9F%D0%B5%D1%87%D0%B5%D0%BD%D0%B8_%D0%B1%D0%BE%D0%BB%D0%BE%D1%9A%D0%B5%D0%B7%D0%B5_%D0%BC%D0%B0%D0%BA%D0%B0%D1%80%D0%BE%D0%BD%D0%B8.jpg) | Viktorija N. Ivanov | CC BY-SA 4.0 |
| Kabeljauw met puree en rode bietjes | [Dorschfilet Hafenliebe Warnemünde.jpg](https://commons.wikimedia.org/wiki/File:Dorschfilet_Hafenliebe_Warnem%C3%BCnde.jpg) | Benreis | CC BY-SA 4.0 |
| Spaghetti met tonijn en tomaat | [Spaghetti with skipjack tuna sauce.jpg](https://commons.wikimedia.org/wiki/File:Spaghetti_with_skipjack_tuna_sauce.jpg) | Miyuki Meinaka | CC BY-SA 4.0 |
| Dal van rode linzen met rijst | [Rice with Lentils.jpg](https://commons.wikimedia.org/wiki/File:Rice_with_Lentils.jpg) | Mrsagar105 | CC BY-SA 4.0 |
| Chili sin carne met bonen en linzen | [Chilli sine carne Zur Tanne Harsdorf.jpg](https://commons.wikimedia.org/wiki/File:Chilli_sine_carne_Zur_Tanne_Harsdorf.jpg) | Benreis | CC BY-SA 4.0 |
| Ratatouille met couscous en kikkererwten | [Ratatouille.jpg](https://commons.wikimedia.org/wiki/File:Ratatouille.jpg) | Marcus Guimarães | CC BY 2.0 |
| Gado-gado met pindasaus | [Gado-gado in Jakarta.JPG](https://commons.wikimedia.org/wiki/File:Gado-gado_in_Jakarta.JPG) | Sakurai Midori | CC BY 3.0 |
| Spaanse tortilla met tomatensalade | [Tortilla Española.jpg](https://commons.wikimedia.org/wiki/File:Tortilla_Espa%C3%B1ola.jpg) | Juan Emilio Prades Bel | CC BY-SA 4.0 |
| Gevulde paprika's met rijst, kikkererwten en feta | [Speca te mbushura ( Stuffes peppers).jpg](https://commons.wikimedia.org/wiki/File:Speca_te_mbushura_(_Stuffes_peppers).jpg) | Tahir Qalliu | CC BY-SA 4.0 |
| Gekookte eieren met cherrytomaten | [Boiled Egg - Crossection.jpg](https://commons.wikimedia.org/wiki/File:Boiled_Egg_-_Crossection.jpg) | Ramesh NG | CC BY-SA 2.0 |
| Studentenhaver | [2021-01-06 12 15 43 Cranberry trail mix with cranberries, peanuts, raisins, walnuts, almonds, sunflower seeds, pepitas in the Franklin Farm section of Oak Hill, Fairfax County, Virginia.jpg](https://commons.wikimedia.org/wiki/File:2021-01-06_12_15_43_Cranberry_trail_mix_with_cranberries,_peanuts,_raisins,_walnuts,_almonds,_sunflower_seeds,_pepitas_in_the_Franklin_Farm_section_of_Oak_Hill,_Fairfax_County,_Virginia.jpg) | Famartin | CC BY-SA 4.0 |
| Fruitsalade | [Fruit salad (1).jpg](https://commons.wikimedia.org/wiki/File:Fruit_salad_(1).jpg) | Renee Comet (Photographer) | Public domain |
| Edamame met citroen en chili | [Shelled edamame beans.jpg](https://commons.wikimedia.org/wiki/File:Shelled_edamame_beans.jpg) | Fumikas Sagisavas | CC0 |
| Kip teriyaki met broccoli en zilvervliesrijst | [Teriyaki Chicken (2225347101).jpg](https://commons.wikimedia.org/wiki/File:Teriyaki_Chicken_(2225347101).jpg) | David Pursehouse from Kawasaki, Japan | CC BY 2.0 |
| Kipshoarma met yoghurtsaus en salade | [Chicken Shwarama plate.jpeg](https://commons.wikimedia.org/wiki/File:Chicken_Shwarama_plate.jpeg) | User:CrunchySkies | CC BY-SA 3.0 |
| Varkenshaas met spruitjes en zoete aardappel | [Pork Tenderloin on cutting board.jpg](https://commons.wikimedia.org/wiki/File:Pork_Tenderloin_on_cutting_board.jpg) | Taylorderek | CC BY 4.0 |
| Biefstuk met bloemkoolpuree en sperziebonen | [Filet de bœuf (9066186143).jpg](https://commons.wikimedia.org/wiki/File:Filet_de_b%C5%93uf_(9066186143).jpg) | Mike65444 | CC BY-SA 2.0 |
| Kip tandoori met komkommerraita en rijst | [TandooriChicken.jpg](https://commons.wikimedia.org/wiki/File:TandooriChicken.jpg) | AngMoKio | CC BY-SA 3.0 |
| Ovenschotel met kalkoengehakt, broccoli en mozzarella | [Nudelauflauf mit Hack und Brokkoli (3936368383).jpg](https://commons.wikimedia.org/wiki/File:Nudelauflauf_mit_Hack_und_Brokkoli_(3936368383).jpg) | Katrin Gilger | CC BY-SA 2.0 |
| Kabeljauw uit de oven met aardappel en tomaat | [Cuisine of Spain-Bacalo al horno 001.JPG](https://commons.wikimedia.org/wiki/File:Cuisine_of_Spain-Bacalo_al_horno_001.JPG) | Valdavia | CC BY-SA 3.0 |
| Pannenkoekjes van havermout en hüttenkäse | [Silver Dollar Pancakes with Blueberry (5076901336).jpg](https://commons.wikimedia.org/wiki/File:Silver_Dollar_Pancakes_with_Blueberry_(5076901336).jpg) | TheCulinaryGeek from Chicago, USA | CC BY 2.0 |
| Roerbak van kalkoen met paprika, champignons en rijst | [DFC 2428 Sizzling stir-fried chicken with red peppers and onions served alongside a mound of steamed white rice.jpg](https://commons.wikimedia.org/wiki/File:DFC_2428_Sizzling_stir-fried_chicken_with_red_peppers_and_onions_served_alongside_a_mound_of_steamed_white_rice.jpg) | PattayaPatrol | CC BY-SA 4.0 |
| Quinoabowl met kip, edamame en broccoli | ["Pilaf" of brown rice, quinoa, and vegetables, grilled chicken thigh meat, and sautéed broccoli sprouts 長粒玄米とキヌアのピラフもどき、鶏モモのグリル、芽キャベツのソテー.jpg](https://commons.wikimedia.org/wiki/File:%22Pilaf%22_of_brown_rice,_quinoa,_and_vegetables,_grilled_chicken_thigh_meat,_and_saut%C3%A9ed_broccoli_sprouts_%E9%95%B7%E7%B2%92%E7%8E%84%E7%B1%B3%E3%81%A8%E3%82%AD%E3%83%8C%E3%82%A2%E3%81%AE%E3%83%94%E3%83%A9%E3%83%95%E3%82%82%E3%81%A9%E3%81%8D%E3%80%81%E9%B6%8F%E3%83%A2%E3%83%A2%E3%81%AE%E3%82%B0%E3%83%AA%E3%83%AB%E3%80%81%E8%8A%BD%E3%82%AD%E3%83%A3%E3%83%99%E3%83%84%E3%81%AE%E3%82%BD%E3%83%86%E3%83%BC.jpg) | naotakem | CC BY 2.0 |

De foto's zijn bijgesneden tot 4:3 en verkleind. Foto's onder CC BY-SA blijven onder CC BY-SA.
